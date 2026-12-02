import asyncio
import time
from collections.abc import Callable
from types import ModuleType
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import decrypt_smb_password
from app.models.catalog import Game
from app.models.gog import GogDownload, GogDownloadStatus
from app.models.system import User
from app.repositories import game_repository, gog_repository, gog_wishlist_repository
from app.services import game_service, gog_download_service, gog_service, job_registry
from app.services.exceptions import ConflictError, NotFoundError
from app.services.gog_client import GogNotConfiguredError
from app.services.igdb_client import EXTERNAL_SOURCE_GOG, IGDBClient
from app.services.job_registry import JobDefinition, JobRunStatus
from app.services.sync_manual_match import find_unique_manual_game

JOB_GOG_IMPORT = "gog_import"
JOB_GOG_DOWNLOAD = "gog_download"

# The drainer re-checks the queue once after a short grace pause before exiting —
# a queue request landing in the same moment it found an empty queue still gets
# picked up by the same run instead of sitting until the next trigger.
_DOWNLOAD_DRAIN_GRACE_SECONDS = 5.0
# DB progress writes are throttled (every 5 MB or 2 s) so a fast download doesn't
# commit on every 1 MB chunk; the Jobs UI progress bar still moves on every chunk.
_DOWNLOAD_PROGRESS_FLUSH_BYTES = 5 * 1024 * 1024
_DOWNLOAD_PROGRESS_FLUSH_SECONDS = 2.0
_DOWNLOAD_CHUNK_BYTES = 1024 * 1024

# Same pacing as the Steam import: IGDB's free tier allows 4 requests/second, and
# IGDBClient rate-limits request starts to that, so matching can run more imports
# concurrently without tripping 429s. Phase 1 below needs no pacing at all: it only
# upserts rows locally and makes no API calls.
_IGDB_MATCH_CONCURRENCY = 8
# external_games lookups are batched into one query per chunk instead of one per game.
_IGDB_LOOKUP_BATCH_SIZE = 50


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
    igdb_client: IGDBClient, gog_product_ids: list[int]
) -> tuple[dict[int, int], dict[int, str]]:
    """GOG product ids to IGDB ids, in batches. Returns (resolved, failed): an id absent from
    resolved simply has no IGDB match, while a failed id maps to its lookup error — the
    caller records those as failures, the way a per-game lookup failure used to be. A
    failed batch falls back to one lookup per game in it, so one bad id can't sink the
    whole chunk."""
    resolved: dict[int, int] = {}
    failed: dict[int, str] = {}
    for start in range(0, len(gog_product_ids), _IGDB_LOOKUP_BATCH_SIZE):
        chunk = gog_product_ids[start : start + _IGDB_LOOKUP_BATCH_SIZE]
        try:
            resolved.update(await igdb_client.get_igdb_ids_for_external(EXTERNAL_SOURCE_GOG, chunk))
        except Exception:
            for product_id in chunk:
                try:
                    igdb_id = await igdb_client.get_igdb_id_for_external(EXTERNAL_SOURCE_GOG, str(product_id))
                    if igdb_id is not None:
                        resolved[product_id] = igdb_id
                except Exception as exc:
                    failed[product_id] = str(exc)
    return resolved, failed


async def _match_to_igdb(db: Session, igdb_client: IGDBClient, igdb_id: int) -> int:
    """Imports the IGDB game (and its hierarchical DLC/expansion/pack children) if it
    isn't already in VGT, and returns its local Game id. The caller resolves the GOG
    product id to igdb_id first (batched, see _resolve_igdb_ids)."""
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
    """Fetches + caches + IGDB-matches the user's owned GOG library and wishlist —
    nothing more. Every run is a full check: phase 1 re-fetches the whole library
    from GOG, and phase 2 re-checks every non-dismissed entry against IGDB, matched
    or not — so a mapping that appeared (or changed) since the last import is picked
    up on the next press of Run Import. This job never writes to
    LibraryItem/GameProgress; applying GOG's data to VGT is always a separate,
    explicit, user-confirmed action (see gog_service.sync_entries and
    gog_wishlist_service.sync_entries), triggered from the Settings → GOG Sync page."""
    user = db.scalars(select(User)).first()
    refresh_token = decrypt_smb_password(user.gog_refresh_token) if user else None
    if not refresh_token:
        raise GogNotConfiguredError(
            "GOG isn't connected yet — connect it in Settings → Integrations."
        )

    # Fresh, short-lived clients rather than any shared instance — same reasoning as
    # steam_jobs.py: this job runs on a plain threading.Thread with no event loop of its
    # own until asyncio.run() creates one here.
    igdb_client = IGDBClient()
    try:
        # The library fetch — and the save of its rotation — hold the GOG refresh
        # lock (see gog_service.locked_client): the drainer or an interactive
        # installer call presenting the same stored token at the same moment would
        # otherwise spend it twice and fail with an auth error. The save lands on
        # locked_client's exit, straight after the fetch, so a later failure in
        # this run can't leave the account holding a spent token.
        async with gog_service.locked_client(db, user) as gog_client:
            owned_games = await gog_client.get_owned_library()

        succeeded = 0
        failures: list[dict[str, Any]] = []
        owned_product_ids: set[int] = set()
        # Phase 1: fast local upserts of every GOG entry (no IGDB calls yet, so no
        # pacing). Cached entries absent from this response are left alone, not pruned:
        # GOG's library endpoint can omit games on a transient failure, so pruning on
        # absence would delete real rows.
        # Full check, every run: phase 2 below re-checks every non-dismissed entry,
        # matched or not, against IGDB. Dismissed entries stay excluded — the user
        # explicitly hid those rows.
        candidates: list[tuple[int, str, int | None]] = []
        for index, gog_game in enumerate(owned_games):
            try:
                entry = gog_repository.upsert_entry(db, gog_game.product_id, gog_game.name)
                owned_product_ids.add(gog_game.product_id)
                if not entry.dismissed:
                    candidates.append((gog_game.product_id, gog_game.name, entry.game_id))
                succeeded += 1
            except Exception as exc:  # noqa: BLE001 - one bad upsert must not abort the batch
                db.rollback()
                failures.append({"gameId": gog_game.product_id, "gameName": gog_game.name, "error": str(exc)})
            report_progress(index + 1, len(owned_games))
        db.commit()

        # Phase 2: full IGDB re-check of every candidate concurrently (see
        # _match_candidates, shared with the wishlist phase below).
        if candidates:
            succeeded, phase2_failures = await _match_candidates(
                db, session_factory, igdb_client, candidates, gog_repository, succeeded, report_progress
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
                db, session_factory, igdb_client, report_progress, owned_product_ids
            )
        except Exception as exc:  # noqa: BLE001 - see comment above
            result["wishlist"] = {"total": 0, "succeeded": 0, "failed": 0, "failures": [], "error": str(exc)}

        # Second save, in case the token rotated again during the run (the
        # first save — on locked_client's exit above — already covers the refresh
        # from the library fetch). Compare-and-swap: phase 2 makes no GOG calls,
        # so this is a no-op unless another caller rotated past this run, in
        # which case it must not overwrite the newer token with this client's
        # now-stale one. The client is closed by then; the save only reads its
        # cached token attributes, no I/O.
        gog_service.persist_refresh_token(db, user, gog_client)

        return result
    finally:
        await igdb_client.aclose()


async def _match_candidates(
    db: Session,
    session_factory: Callable[[], Session],
    igdb_client: IGDBClient,
    candidates: list[tuple[int, str, int | None]],
    repository: ModuleType,
    succeeded: int,
    report_progress: Callable[[int, int], None],
) -> tuple[int, list[dict[str, Any]]]:
    """Full IGDB re-check of every candidate concurrently, shared by the owned and
    wishlist phases — both tables expose the same repository functions
    (get_entry, get_entry_by_game_id, set_game_id, list_all_entries). Lookups are
    batched first (one query per 50 ids instead of one per game); only the imports
    run concurrently, capped by _IGDB_MATCH_CONCURRENCY with IGDBClient's own rate
    limiting keeping request starts at the free tier's 4/second. Progress is reported
    per checked game. Returns the updated succeeded count and the failures list."""
    failures: list[dict[str, Any]] = []
    name_by_product_id = {product_id: name for product_id, name, _ in candidates}
    current_game_by_product_id = {product_id: game_id for product_id, _, game_id in candidates}
    resolved, lookup_failed = await _resolve_igdb_ids(
        igdb_client, [product_id for product_id, _, _ in candidates]
    )
    # A lookup failure for an already-linked game is best-effort only: the existing
    # link and the fresh cache stay valid, so it neither fails the import nor appears
    # in failures. Only unmatched games lose anything.
    for product_id, error in lookup_failed.items():
        if current_game_by_product_id[product_id] is None:
            succeeded -= 1
            failures.append({"gameId": product_id, "gameName": name_by_product_id[product_id], "error": error})
    # Current IGDB id of each already-linked game, in one query — the re-link decision
    # below compares against it.
    linked_game_ids = {game_id for game_id in current_game_by_product_id.values() if game_id is not None}
    igdb_by_game_id: dict[int, int | None] = {}
    if linked_game_ids:
        rows = db.execute(select(Game.id, Game.igdb_id).where(Game.id.in_(linked_game_ids))).all()
        igdb_by_game_id = dict(rows)
    # Game ids already linked by some entry in this table — the name fallback must never
    # point a second entry at one of them (see sync_manual_match).
    table_linked_game_ids = {
        entry.game_id for entry in repository.list_all_entries(db) if entry.game_id is not None
    }
    semaphore = asyncio.Semaphore(_IGDB_MATCH_CONCURRENCY)
    matched = 0

    async def _match_one(product_id: int, game_name: str, current_game_id: int | None) -> None:
        nonlocal succeeded, matched
        async with semaphore:
            # One session per match: the run's session is not safe for concurrent use,
            # so one task's rollback() used to be able to wipe another task's in-flight
            # import (and a commit could land another task's half-finished upsert).
            # HTTP stays concurrent — only each task's DB work moves onto its own session.
            task_db = session_factory()
            try:
                igdb_id = resolved.get(product_id)
                if current_game_id is None:
                    if igdb_id is not None:
                        game_id = await _match_to_igdb(task_db, igdb_client, igdb_id)
                    elif product_id in lookup_failed:
                        # The IGDB lookup itself errored (already recorded as a failure
                        # above) — the name fallback only runs when IGDB definitively
                        # has no match, not on a lookup error.
                        return
                    else:
                        # No IGDB match: fall back to a lone hand-added game with the
                        # same (normalized) name, if there is one.
                        manual = find_unique_manual_game(
                            task_db, game_name, exclude_game_ids=table_linked_game_ids
                        )
                        if manual is None:
                            return  # no IGDB match — the entry stays cached, unmatched
                        # A concurrent match in this same run may have claimed the game
                        # since the exclusion set was built — never link one game to
                        # two entries in this table.
                        if repository.get_entry_by_game_id(task_db, manual.id) is not None:
                            return
                        game_id = manual.id
                else:
                    current_igdb_id = igdb_by_game_id.get(current_game_id)
                    # Only IGDB-sourced links are revisited. A link to a custom game
                    # (no igdb_id) is the user's explicit choice and is never
                    # overwritten, and a mapping that vanished never unmatches a good link.
                    if current_igdb_id is None or igdb_id is None or igdb_id == current_igdb_id:
                        return
                    game_id = await _match_to_igdb(task_db, igdb_client, igdb_id)
                entry = repository.get_entry(task_db, product_id)
                if entry is not None:
                    repository.set_game_id(task_db, entry, game_id)
                    task_db.commit()
            except Exception as exc:  # noqa: BLE001 - one bad match must not abort the batch
                task_db.rollback()
                if current_game_id is None:
                    # Phase 1 already counted this game as succeeded — a Phase 2 IGDB
                    # failure means the import actually failed for it.
                    succeeded -= 1
                    failures.append({"gameId": product_id, "gameName": game_name, "error": str(exc)})
                # For an already-linked game the old link survives a failed re-link,
                # so it is not an import failure — just a re-check that didn't land
                # this run.
            finally:
                # A factory that hands back the caller's own session (the tests'
                # `lambda: db_session`) must not be closed out from under the run —
                # only close a session this task owns.
                if task_db is not db:
                    task_db.close()
                matched += 1
                report_progress(matched, len(candidates))

    await asyncio.gather(*(_match_one(product_id, name, game_id) for product_id, name, game_id in candidates))
    return succeeded, failures


async def _import_wishlist(
    db: Session,
    session_factory: Callable[[], Session],
    igdb_client: IGDBClient,
    report_progress: Callable[[int, int], None],
    owned_product_ids: set[int],
) -> dict[str, Any]:
    """Fetches + caches + IGDB-matches the user's GOG wishlist — same two phases as
    the owned import, through the shared _match_candidates. GOG's wishlist has ids
    only; names come from the public products endpoint, only for entries that don't
    have a real one yet. A game bought since the last import disappears from GOG's
    wishlist but stays in ours — its wishlist row is pruned so the GOG Sync table
    doesn't show a stale wishlist row alongside the new owned row."""
    user = db.scalars(select(User)).first()
    if user is None:
        raise GogNotConfiguredError("GOG isn't connected yet — connect it in Settings → Integrations.")

    # The wishlist fetch holds the GOG refresh lock, like the owned library fetch:
    # the drainer or an interactive call presenting the same stored token at the
    # same moment would otherwise spend it twice. Titles come from the public
    # products endpoint (no sign-in), resolved in the same block for simplicity —
    # one batched call per 50 ids, no refresh involved.
    async with gog_service.locked_client(db, user) as gog_client:
        product_ids = await gog_client.get_wishlist_ids()
        needs_name = [
            product_id
            for product_id in product_ids
            if (entry := gog_wishlist_repository.get_entry(db, product_id)) is None
            or entry.gog_name == _placeholder_name(product_id)
        ]
        titles: dict[int, str] = {}
        for start in range(0, len(needs_name), _IGDB_LOOKUP_BATCH_SIZE):
            try:
                titles.update(
                    await gog_client.get_product_titles(needs_name[start : start + _IGDB_LOOKUP_BATCH_SIZE])
                )
            except Exception:  # noqa: BLE001 - names are cosmetic; matching goes by id
                continue

    stale_entries = [
        entry
        for entry in gog_wishlist_repository.list_all_entries(db)
        if entry.gog_product_id in owned_product_ids
    ]
    for stale in stale_entries:
        db.delete(stale)
    if stale_entries:
        db.commit()

    # A game removed from the GOG wishlist itself should disappear from ours too.
    # Safety: only runs when we actually got wishlist data back — an empty response
    # is skipped rather than risking wiping the table on a flaky fetch.
    if product_ids:
        fresh_ids = set(product_ids)
        removed_entries = [
            entry
            for entry in gog_wishlist_repository.list_all_entries(db)
            if entry.gog_product_id not in fresh_ids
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
    candidates: list[tuple[int, str, int | None]] = []
    for index, product_id in enumerate(product_ids):
        if product_id in owned_product_ids:
            # Owned wins over wishlisted: the stale row was pruned above, and
            # re-upserting it here would put the game back in both lists even
            # when GOG still lists a bought game as wishlisted.
            report_progress(index + 1, len(product_ids))
            continue
        # Prefer the fresh title; keep a real stored name over the placeholder when
        # the lookup missed (a failed lookup must not clobber a good name).
        name = titles.get(product_id) or _placeholder_name(product_id)
        try:
            existing = gog_wishlist_repository.get_entry(db, product_id)
            if existing is not None and existing.gog_name != _placeholder_name(product_id):
                name = titles.get(product_id) or existing.gog_name
            entry = gog_wishlist_repository.upsert_entry(db, product_id, name)
            if not entry.dismissed:
                candidates.append((product_id, name, entry.game_id))
            succeeded += 1
        except Exception as exc:  # noqa: BLE001 - one bad upsert must not abort the batch
            db.rollback()
            failures.append({"gameId": product_id, "gameName": name, "error": str(exc)})
        report_progress(index + 1, len(product_ids))
    db.commit()

    # Phase 2: full IGDB re-check (batched lookups + progress, same rules as owned).
    if candidates:
        succeeded, phase2_failures = await _match_candidates(
            db, session_factory, igdb_client, candidates, gog_wishlist_repository, succeeded, report_progress
        )
        failures.extend(phase2_failures)

    return {
        "total": len(product_ids),
        "succeeded": succeeded,
        "failed": len(failures),
        "failures": failures,
    }


def _placeholder_name(product_id: int) -> str:
    return f"GOG product {product_id}"


DEFINITION_GOG_IMPORT = JobDefinition(id=JOB_GOG_IMPORT, run=run, listed=False)


def ensure_download_job_running(db: Session, session_factory: Callable[[], Session]) -> None:
    """Triggers the download drainer when rows are queued and it isn't already running —
    called from the queue endpoint and the installers read, so a row queued in the same
    moment the drainer found an empty queue still gets picked up."""
    if gog_download_service.next_queued_download(db) is None:
        return
    try:
        state = job_registry.get_state(JOB_GOG_DOWNLOAD)
    except NotFoundError:
        return  # job not registered (tests that don't register jobs)
    if state.status == JobRunStatus.RUNNING:
        return
    try:
        job_registry.trigger_run(JOB_GOG_DOWNLOAD, session_factory)
    except ConflictError:
        pass  # started between the state check and the trigger — the running drainer picks the row up


def run_download(
    session_factory: Callable[[], Session],
    report_progress: Callable[[int, int], None] | None = None,
) -> dict[str, Any]:
    db = session_factory()
    try:
        return asyncio.run(_download_drain(db, report_progress or (lambda current, total: None)))
    finally:
        db.close()


async def _download_drain(db: Session, report_progress: Callable[[int, int], None]) -> dict[str, Any]:
    """Works the gog_downloads queue oldest-first, one file at a time, until it is
    empty — then one grace re-check, so a queue request landing in the same moment
    the queue looked empty still gets picked up by this run. One bad file never
    aborts the drain: it is marked failed and the next queued file downloads.
    Rows left "downloading" by a restart or crash are reset to queued up front."""
    gog_download_service.reset_stale_downloads(db)
    downloaded = 0
    failures: list[dict[str, Any]] = []
    while True:
        row = gog_download_service.next_queued_download(db)
        if row is None:
            await asyncio.sleep(_DOWNLOAD_DRAIN_GRACE_SECONDS)
            row = gog_download_service.next_queued_download(db)
            if row is None:
                break
        try:
            await _download_one(db, row, report_progress)
            downloaded += 1
        except Exception as exc:  # noqa: BLE001 - one bad file must not abort the drain
            db.rollback()
            gog_download_service.set_status(
                db, row, GogDownloadStatus.FAILED, error=str(exc)[:512]
            )
            failures.append({"fileId": row.file_id, "error": str(exc)})
    return {"downloaded": downloaded, "failed": len(failures), "failures": failures}


async def _download_one(
    db: Session, row: GogDownload, report_progress: Callable[[int, int], None]
) -> None:
    """Downloads one queued installer file to the NAS: resolves its downlink at
    download time (the CDN URL is time-limited and never stored), streams it to a
    .part file in uploads/gog-installers/<product id>/, then renames it into place
    and verifies the size. A partial file is deleted on failure."""
    user = db.scalars(select(User)).first()
    if user is None:
        raise GogNotConfiguredError("No user account found.")
    # The listing + downlink resolution hold the GOG refresh lock (see
    # gog_service.locked_client): the drainer, the import job and the interactive
    # installer routes all refresh from the same stored token, and two of them
    # presenting it at once spends it twice. The lock is released before the
    # actual download streams — only the refresh-then-persist sequence is
    # serialized, not the (long) file transfer.
    async with gog_service.locked_client(db, user) as client:
        groups = await client.get_product_downloads(row.gog_product_id)
        downlink = next(
            (
                f.downlink
                for group in groups
                for installer in group.installers
                for f in installer.files
                if installer.id == row.installer_id and f.id == row.file_id
            ),
            None,
        )
        if downlink is None:
            raise NotFoundError(f"No GOG installer file {row.file_id} for this game")
        url = await client.resolve_downlink(downlink)

    filename = gog_download_service.filename_from_url(url, f"{row.file_id}.bin")
    gog_download_service.set_filename(db, row, filename)
    gog_download_service.set_status(db, row, GogDownloadStatus.DOWNLOADING)
    target_dir = gog_download_service.get_downloads_dir() / str(row.gog_product_id)
    target_dir.mkdir(parents=True, exist_ok=True)
    final_path = target_dir / filename
    tmp_path = target_dir / f"{filename}.part"
    # GOG's API file sizes are rounded to whole megabytes, so the queued total is
    # only an estimate — the served file is up to ~1 MB bigger, and exact-matching
    # against it fails every download. Trust the HTTP layer instead: ask for the
    # file uncompressed (httpx would otherwise transparently decode a gzipped
    # response, so the decoded byte count overshoots the Content-Length), and treat
    # Content-Length as authoritative only when nothing re-encoded the body. A
    # completed stream with no usable Content-Length is accepted as-is, and the
    # row's total is corrected to the bytes actually written, so the on-disk
    # verification and the UI agree on the true size afterwards.
    total = row.total_size
    expected_size: int | None = None
    downloaded_bytes = 0
    last_flush_bytes = 0
    last_flush_at = time.monotonic()
    try:
        timeout = httpx.Timeout(connect=10.0, read=300.0, write=10.0, pool=10.0)
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=True) as http:
            async with http.stream("GET", url, headers={"Accept-Encoding": "identity"}) as response:
                response.raise_for_status()
                content_length = int(response.headers.get("content-length", 0))
                content_encoding = (response.headers.get("content-encoding") or "").lower()
                if content_length > 0 and content_encoding in ("", "identity"):
                    expected_size = content_length
                    total = expected_size
                with open(tmp_path, "wb") as handle:
                    async for chunk in response.aiter_bytes(_DOWNLOAD_CHUNK_BYTES):
                        handle.write(chunk)
                        downloaded_bytes += len(chunk)
                        report_progress(downloaded_bytes, total)
                        now = time.monotonic()
                        if (
                            downloaded_bytes - last_flush_bytes >= _DOWNLOAD_PROGRESS_FLUSH_BYTES
                            or now - last_flush_at >= _DOWNLOAD_PROGRESS_FLUSH_SECONDS
                        ):
                            gog_download_service.set_progress(db, row, downloaded_bytes)
                            last_flush_bytes = downloaded_bytes
                            last_flush_at = now
        if expected_size is not None and downloaded_bytes != expected_size:
            raise OSError(f"Downloaded {downloaded_bytes} bytes, expected {expected_size}")
        tmp_path.replace(final_path)
        gog_download_service.set_progress(db, row, downloaded_bytes)
        gog_download_service.set_total_size(db, row, downloaded_bytes)
        gog_download_service.set_status(db, row, GogDownloadStatus.COMPLETED)
    except BaseException:
        tmp_path.unlink(missing_ok=True)
        raise


DEFINITION_GOG_DOWNLOAD = JobDefinition(id=JOB_GOG_DOWNLOAD, run=run_download)
