import asyncio
from collections.abc import Callable
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.system import User
from app.repositories import steam_repository, steam_wishlist_repository
from app.services import store_import
from app.services.igdb_client import EXTERNAL_SOURCE_STEAM, IGDBClient
from app.services.job_registry import JobDefinition
from app.services.steam_client import SteamClient

JOB_STEAM_IMPORT = "steam_import"



class SteamNotConfiguredError(Exception):
    """Raised when either STEAM_API_KEY or the user's SteamID64 isn't set yet."""


class SteamProfilePrivateError(Exception):
    """Raised when Steam's response has no "games" key at all — a private/friends-only
    profile, not "this account owns 0 games" (see SteamClient.get_owned_games)."""


def run(
    session_factory: Callable[[], Session],
    report_progress: Callable[[int, int], None] | None = None,
) -> dict[str, Any]:
    db = session_factory()
    try:
        return asyncio.run(_import(db, session_factory, report_progress or (lambda current, total: None)))
    finally:
        db.close()

async def _import(
    db: Session, session_factory: Callable[[], Session], report_progress: Callable[[int, int], None]
) -> dict[str, Any]:
    """Fetches + caches + IGDB-matches the user's Steam library and wishlist — nothing more.
    Every run is a full check: phase 1 re-fetches the whole library from Steam, and phase 2
    re-checks every non-dismissed entry against IGDB, matched or not — so a mapping that
    appeared (or changed) since the last import is picked up on the next press of Run Import.
    This job never writes to LibraryItem/GameProgress, for tracked or untracked games alike;
    applying Steam's data to VGT is always a separate, explicit, user-confirmed action (see
    steam_service.sync_entries / steam_wishlist_service.sync_entries), triggered from the
    Insights → Steam Sync page."""
    settings = get_settings()
    user = db.scalars(select(User)).first()
    if not settings.steam_api_key or not (user and user.steam_id_64):
        raise SteamNotConfiguredError(
            "Steam isn't configured yet — set STEAM_API_KEY in .env and add a SteamID64 in "
            "Settings → Integrations."
        )

    # Fresh, short-lived clients rather than any shared instance — same reasoning as
    # resync_jobs.py: this job runs on a plain threading.Thread with no event loop of its
    # own until asyncio.run() creates one here.
    steam_client = SteamClient(api_key=settings.steam_api_key)
    igdb_client = IGDBClient()
    try:
        owned_games = await steam_client.get_owned_games(user.steam_id_64)
        if owned_games is None:
            raise SteamProfilePrivateError(
                "Steam profile is private or has no game details visible — check its privacy "
                "settings (Game details must be Public)."
            )

        succeeded = 0
        failures: list[dict[str, Any]] = []
        owned_app_ids: set[int] = set()
        # Phase 1: fast local upserts of every Steam entry (no IGDB calls yet, so no
        # pacing — the old per-entry sleep is what made re-imports slow even with
        # nothing new to match). Cached entries absent from this response are left
        # alone, not pruned: Steam's API is known to omit games from its response
        # (see the VR titles that never appear), so pruning on absence would delete
        # real rows on a transient omission.
        # Full check, every run: phase 2 below re-checks every non-dismissed entry,
        # matched or not, against IGDB. Dismissed entries stay excluded — the user
        # explicitly hid those rows.
        candidates: list[tuple[int, str, int | None]] = []
        for index, steam_game in enumerate(owned_games):
            try:
                entry = steam_repository.upsert_entry(
                    db, steam_game.app_id, steam_game.name, steam_game.playtime_minutes, steam_game.last_played_at
                )
                owned_app_ids.add(steam_game.app_id)
                if not entry.dismissed:
                    candidates.append((steam_game.app_id, steam_game.name, entry.game_id))
                succeeded += 1
            except Exception as exc:  # noqa: BLE001 - one bad upsert must not abort the batch
                db.rollback()
                failures.append({"gameId": steam_game.app_id, "gameName": steam_game.name, "error": str(exc)})
            report_progress(index + 1, len(owned_games))
        db.commit()

        # Phase 2: full IGDB re-check of every candidate concurrently (see
        # store_import.match_candidates — the shared pipeline for every store).
        if candidates:
            succeeded, phase2_failures = await store_import.match_candidates(
                db,
                session_factory,
                igdb_client,
                candidates,
                steam_repository,
                EXTERNAL_SOURCE_STEAM,
                succeeded,
                report_progress,
            )
            failures.extend(phase2_failures)

        result: dict[str, Any] = {
            "total": len(owned_games),
            "succeeded": succeeded,
            "failed": len(failures),
            "failures": failures,
        }

        # A separate try/except around the whole phase — a wishlist-side problem (e.g. a
        # transient network error) must never roll back or hide the owned-games results
        # already committed above.
        try:
            result["wishlist"] = await _import_wishlist(
                db, session_factory, steam_client, igdb_client, user.steam_id_64, report_progress, owned_app_ids
            )
        except Exception as exc:  # noqa: BLE001 - see comment above
            result["wishlist"] = {"total": 0, "succeeded": 0, "failed": 0, "failures": [], "error": str(exc)}

        return result
    finally:
        await steam_client.aclose()
        await igdb_client.aclose()


async def _import_wishlist(
    db: Session,
    session_factory: Callable[[], Session],
    steam_client: SteamClient,
    igdb_client: IGDBClient,
    steam_id_64: str,
    report_progress: Callable[[int, int], None],
    owned_app_ids: set[int],
) -> dict[str, Any]:
    wishlist_items = await steam_client.get_wishlist(steam_id_64)

    # A game bought since the last import disappears from Steam's wishlist but stays in
    # ours — drop any wishlist entry whose app id now shows up in the owned list so the
    # Steam Sync table doesn't show a stale wishlist row alongside the new owned row.
    stale_entries = [
        entry
        for entry in steam_wishlist_repository.list_all_entries(db)
        if entry.steam_app_id in owned_app_ids
    ]
    for stale in stale_entries:
        db.delete(stale)
    if stale_entries:
        db.commit()

    # A game removed from the Steam wishlist itself should disappear from ours too.
    # Safety: Steam's wishlist endpoint can't distinguish "private" from "genuinely
    # empty", so this only runs when we actually got wishlist data back — an empty
    # response is skipped rather than risking wiping the table on a private profile.
    if wishlist_items:
        fresh_app_ids = {item.app_id for item in wishlist_items}
        removed_entries = [
            entry
            for entry in steam_wishlist_repository.list_all_entries(db)
            if entry.steam_app_id not in fresh_app_ids
        ]
        for removed in removed_entries:
            db.delete(removed)
        if removed_entries:
            db.commit()

    succeeded = 0
    failures: list[dict[str, Any]] = []
    # Phase 1: fast local upserts (no API calls, so no pacing — same as owned above).
    # Full check, same as owned: every non-dismissed entry is a phase-2 candidate,
    # matched or not, so a mapping that appeared or changed is picked up on re-import.
    # The name is carried along for the manual-game fallback (see
    # store_import.match_candidates): the stored steam_name, never the
    # "Steam App <id>" placeholder, which GetWishlist never gives a name for.
    candidates: list[tuple[int, str, int | None]] = []
    for index, item in enumerate(wishlist_items):
        try:
            existing = steam_wishlist_repository.get_entry(db, item.app_id)
            # GetWishlist never gives a name (see SteamClient.get_wishlist) — keep whatever
            # name a prior match/custom-add already resolved rather than clobbering it with
            # the placeholder on every re-run.
            steam_name = existing.steam_name if existing else f"Steam App {item.app_id}"
            entry = steam_wishlist_repository.upsert_entry(db, item.app_id, steam_name, item.added_at)
            if not entry.dismissed:
                candidates.append((item.app_id, steam_name, entry.game_id))
            succeeded += 1
        except Exception as exc:  # noqa: BLE001 - one bad upsert must not abort the batch
            db.rollback()
            failures.append({"gameId": item.app_id, "error": str(exc)})
        report_progress(index + 1, len(wishlist_items))
    db.commit()

    # Phase 2: full IGDB re-check (batched lookups + progress, same rules as owned:
    # only IGDB-sourced links are revisited, custom links are never overwritten, and
    # a vanished mapping never unmatches a good link). Steam wishlist failures carry
    # no gameName (GetWishlist gives no names), preserved by the shared helper.
    if candidates:
        succeeded, phase2_failures = await store_import.match_candidates(
            db,
            session_factory,
            igdb_client,
            candidates,
            steam_wishlist_repository,
            EXTERNAL_SOURCE_STEAM,
            succeeded,
            report_progress,
            include_game_name_in_failures=False,
        )
        failures.extend(phase2_failures)

    return {
        "total": len(wishlist_items),
        "succeeded": succeeded,
        "failed": len(failures),
        "failures": failures,
    }


DEFINITION_STEAM_IMPORT = JobDefinition(id=JOB_STEAM_IMPORT, run=run, listed=False)
