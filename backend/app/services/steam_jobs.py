import asyncio
from collections.abc import Callable
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.catalog import Game
from app.models.system import User
from app.repositories import game_repository, steam_repository, steam_wishlist_repository
from app.services import game_service
from app.services.igdb_client import IGDBClient
from app.services.job_registry import JobDefinition
from app.services.steam_client import SteamClient
from app.services.sync_manual_match import find_unique_manual_game

JOB_STEAM_IMPORT = "steam_import"

# IGDB's free tier allows 4 requests/second. IGDBClient rate-limits request starts to
# that (see igdb_client.py), so matching can run more imports concurrently than the old
# cap of 4 without tripping 429s. Phase 1 below needs no pacing at all: it only upserts
# rows locally and makes no API calls, so the old 0.2s-per-entry sleep just burned
# ~3 minutes per 1,000-entry library on every import, even when nothing had changed.
_IGDB_MATCH_CONCURRENCY = 8
# external_games lookups are batched into one query per chunk instead of one per game.
_IGDB_LOOKUP_BATCH_SIZE = 50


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


async def _resolve_igdb_ids(
    igdb_client: IGDBClient, steam_app_ids: list[int]
) -> tuple[dict[int, int], dict[int, str]]:
    """Steam AppIDs to IGDB ids, in batches. Returns (resolved, failed): an id absent from
    resolved simply has no IGDB match, while a failed id maps to its lookup error — the
    caller records those as failures, the way a per-game lookup failure used to be. A
    failed batch falls back to one lookup per game in it, so one bad id can't sink the
    whole chunk."""
    resolved: dict[int, int] = {}
    failed: dict[int, str] = {}
    for start in range(0, len(steam_app_ids), _IGDB_LOOKUP_BATCH_SIZE):
        chunk = steam_app_ids[start : start + _IGDB_LOOKUP_BATCH_SIZE]
        try:
            resolved.update(await igdb_client.get_igdb_ids_for_steam_appids(chunk))
        except Exception:
            for app_id in chunk:
                try:
                    igdb_id = await igdb_client.get_igdb_id_for_steam_appid(app_id)
                    if igdb_id is not None:
                        resolved[app_id] = igdb_id
                except Exception as exc:
                    failed[app_id] = str(exc)
    return resolved, failed


async def _match_to_igdb(db: Session, igdb_client: IGDBClient, igdb_id: int) -> int:
    """Imports the IGDB game (and its hierarchical DLC/expansion/pack children) if it
    isn't already in VGT, and returns its local Game id. The caller resolves the Steam
    AppID to igdb_id first (batched, see _resolve_igdb_ids) — shared by the owned-games
    and wishlist loops below."""
    game = game_repository.get_game_by_igdb_id(db, igdb_id)
    if game is None:
        try:
            game_with_status = await game_service.import_game_from_igdb(db, igdb_client, igdb_id)
            game = game_with_status.game
        except IntegrityError:
            # Two concurrent matches can import the same IGDB game at once: each
            # task's session can't see the other's uncommitted row, so the second
            # upsert trips the unique igdb_id. Roll back this session and re-read —
            # the winner's commit has usually landed by now — instead of failing
            # the match. If it hasn't landed yet, import on this session instead:
            # the upsert re-checks by igdb_id first (see
            # game_repository.upsert_game_from_igdb) and no await separates that
            # check from its flush, so the re-import cannot collide again.
            db.rollback()
            game = game_repository.get_game_by_igdb_id(db, igdb_id)
            if game is None:
                game_with_status = await game_service.import_game_from_igdb(db, igdb_client, igdb_id)
                game = game_with_status.game
    return game.id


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

        # Phase 2: full IGDB re-check of every candidate concurrently. Lookups are
        # batched first (one query per 50 ids instead of one per game); only the
        # imports run concurrently, capped by _IGDB_MATCH_CONCURRENCY with IGDBClient's
        # own rate limiting keeping request starts at the free tier's 4/second.
        # Progress is reported per checked game.
        if candidates:
            name_by_app_id = {app_id: name for app_id, name, _ in candidates}
            current_game_by_app_id = {app_id: game_id for app_id, _, game_id in candidates}
            resolved, lookup_failed = await _resolve_igdb_ids(igdb_client, [app_id for app_id, _, _ in candidates])
            # A lookup failure for an already-linked game is best-effort only: the
            # existing link and the fresh cache stay valid, so it neither fails the
            # import nor appears in failures. Only unmatched games lose anything.
            for app_id, error in lookup_failed.items():
                if current_game_by_app_id[app_id] is None:
                    succeeded -= 1
                    failures.append({"gameId": app_id, "gameName": name_by_app_id[app_id], "error": error})
            # Current IGDB id of each already-linked game, in one query — the re-link
            # decision below compares against it.
            linked_game_ids = {game_id for game_id in current_game_by_app_id.values() if game_id is not None}
            igdb_by_game_id: dict[int, int | None] = {}
            if linked_game_ids:
                rows = db.execute(select(Game.id, Game.igdb_id).where(Game.id.in_(linked_game_ids))).all()
                igdb_by_game_id = dict(rows)
            # Game ids already linked by some Steam entry (matched or dismissed) — the
            # name fallback must never point a second entry at one of them (see
            # sync_manual_match.find_unique_manual_game).
            steam_linked_game_ids = {
                entry.game_id for entry in steam_repository.list_all_entries(db) if entry.game_id is not None
            }
            semaphore = asyncio.Semaphore(_IGDB_MATCH_CONCURRENCY)
            matched = 0

            async def _match_one(app_id: int, game_name: str, current_game_id: int | None) -> None:
                nonlocal succeeded, matched
                async with semaphore:
                    # One session per match: the run's session is not safe for
                    # concurrent use, so one task's rollback() used to be able to
                    # wipe another task's in-flight import (and a commit could land
                    # another task's half-finished upsert). HTTP stays concurrent —
                    # only each task's DB work moves onto its own session.
                    task_db = session_factory()
                    try:
                        igdb_id = resolved.get(app_id)
                        if current_game_id is None:
                            if igdb_id is not None:
                                game_id = await _match_to_igdb(task_db, igdb_client, igdb_id)
                            elif app_id in lookup_failed:
                                # The IGDB lookup itself errored (already recorded as a
                                # failure above) — the name fallback only runs when IGDB
                                # definitively has no match, not on a lookup error.
                                return
                            else:
                                # No IGDB match: fall back to a lone hand-added game
                                # with the same (normalized) name, if there is one.
                                manual = find_unique_manual_game(
                                    task_db, game_name, exclude_game_ids=steam_linked_game_ids
                                )
                                if manual is None:
                                    return  # no IGDB match — the entry stays cached, unmatched
                                # A concurrent match in this same run may have claimed
                                # the game since the exclusion set was built — never
                                # link one game to two Steam entries.
                                if steam_repository.get_entry_by_game_id(task_db, manual.id) is not None:
                                    return
                                game_id = manual.id
                        else:
                            current_igdb_id = igdb_by_game_id.get(current_game_id)
                            # Only IGDB-sourced links are revisited. A link to a custom
                            # game (no igdb_id) is the user's explicit choice and is
                            # never overwritten, and a mapping that vanished never
                            # unmatches a good link.
                            if current_igdb_id is None or igdb_id is None or igdb_id == current_igdb_id:
                                return
                            game_id = await _match_to_igdb(task_db, igdb_client, igdb_id)
                        entry = steam_repository.get_entry(task_db, app_id)
                        if entry is not None:
                            steam_repository.set_game_id(task_db, entry, game_id)
                            task_db.commit()
                    except Exception as exc:  # noqa: BLE001 - one bad match must not abort the batch
                        task_db.rollback()
                        if current_game_id is None:
                            # Phase 1 already counted this game as succeeded — a Phase 2
                            # IGDB failure means the import actually failed for it.
                            succeeded -= 1
                            failures.append({"gameId": app_id, "gameName": game_name, "error": str(exc)})
                        # For an already-linked game the old link survives a failed
                        # re-link, so it is not an import failure — just a re-check
                        # that didn't land this run.
                    finally:
                        # A factory that hands back the caller's own session (the
                        # tests' `lambda: db_session`) must not be closed out from
                        # under the run — only close a session this task owns.
                        if task_db is not db:
                            task_db.close()
                        matched += 1
                        report_progress(matched, len(candidates))

            await asyncio.gather(*(_match_one(app_id, name, game_id) for app_id, name, game_id in candidates))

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
    # The name is carried along for the manual-game fallback (see _match_one): the
    # stored steam_name, never the "Steam App <id>" placeholder, which GetWishlist
    # never gives a name for.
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
    # a vanished mapping never unmatches a good link).
    if candidates:
        current_game_by_app_id = {app_id: game_id for app_id, _, game_id in candidates}
        resolved, lookup_failed = await _resolve_igdb_ids(igdb_client, [app_id for app_id, _, _ in candidates])
        for app_id, error in lookup_failed.items():
            if current_game_by_app_id[app_id] is None:
                succeeded -= 1
                failures.append({"gameId": app_id, "error": error})
        linked_game_ids = {game_id for game_id in current_game_by_app_id.values() if game_id is not None}
        igdb_by_game_id: dict[int, int | None] = {}
        if linked_game_ids:
            rows = db.execute(select(Game.id, Game.igdb_id).where(Game.id.in_(linked_game_ids))).all()
            igdb_by_game_id = dict(rows)
        # Same per-store exclusion as the owned-games match above, for the wishlist
        # table's own links.
        wishlist_linked_game_ids = {
            entry.game_id
            for entry in steam_wishlist_repository.list_all_entries(db)
            if entry.game_id is not None
        }
        semaphore = asyncio.Semaphore(_IGDB_MATCH_CONCURRENCY)
        matched = 0

        async def _match_one(app_id: int, steam_name: str, current_game_id: int | None) -> None:
            nonlocal succeeded, matched
            async with semaphore:
                # One session per match, same as the owned-games loop above: the
                # run's session is not safe for concurrent use.
                task_db = session_factory()
                try:
                    igdb_id = resolved.get(app_id)
                    if current_game_id is None:
                        if igdb_id is not None:
                            game_id = await _match_to_igdb(task_db, igdb_client, igdb_id)
                        elif app_id in lookup_failed:
                            return  # lookup errored (already recorded) — no name fallback
                        else:
                            manual = find_unique_manual_game(
                                task_db, steam_name, exclude_game_ids=wishlist_linked_game_ids
                            )
                            if manual is None:
                                return  # no IGDB match — the entry stays cached, unmatched
                            if steam_wishlist_repository.get_entry_by_game_id(task_db, manual.id) is not None:
                                return  # claimed by another wishlist entry in this run
                            game_id = manual.id
                    else:
                        current_igdb_id = igdb_by_game_id.get(current_game_id)
                        if current_igdb_id is None or igdb_id is None or igdb_id == current_igdb_id:
                            return
                        game_id = await _match_to_igdb(task_db, igdb_client, igdb_id)
                    entry = steam_wishlist_repository.get_entry(task_db, app_id)
                    if entry is not None:
                        steam_wishlist_repository.set_game_id(task_db, entry, game_id)
                        task_db.commit()
                except Exception as exc:  # noqa: BLE001 - one bad match must not abort the batch
                    task_db.rollback()
                    if current_game_id is None:
                        # Phase 1 already counted this item as succeeded — a Phase 2
                        # IGDB failure means the import actually failed for it.
                        succeeded -= 1
                        failures.append({"gameId": app_id, "error": str(exc)})
                    # Already-linked: the old link survives, so not an import failure.
                finally:
                    # See the owned-games loop: never close a session this task
                    # doesn't own (a factory returning the run's own session).
                    if task_db is not db:
                        task_db.close()
                    matched += 1
                    report_progress(matched, len(candidates))

        await asyncio.gather(*(_match_one(app_id, name, game_id) for app_id, name, game_id in candidates))

    return {
        "total": len(wishlist_items),
        "succeeded": succeeded,
        "failed": len(failures),
        "failures": failures,
    }


DEFINITION_STEAM_IMPORT = JobDefinition(id=JOB_STEAM_IMPORT, run=run, listed=False)
