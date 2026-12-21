import asyncio
import time
from collections.abc import Callable
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import decrypt_smb_password
from app.models.gog import GogDownload, GogDownloadStatus
from app.models.system import User
from app.repositories import gog_repository, gog_wishlist_repository
from app.services import gog_download_service, gog_service, job_registry, store_import
from app.services.exceptions import ConflictError, NotFoundError
from app.services.gog_client import GogNotConfiguredError
from app.services.igdb_client import EXTERNAL_SOURCE_GOG, IGDBClient
from app.services.job_registry import JobDefinition, JobRunStatus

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

# Matching pace lives in store_import (shared pipeline): IGDB's free tier allows 4
# requests/second, and IGDBClient rate-limits request starts to that. Phase 1 below
# needs no pacing at all: it only upserts rows locally and makes no API calls.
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

            # DLC comes from other endpoints, so a problem there must not cost the user
            # the games (ported from upstream 2.24.6). It is fetched here, inside the
            # locked block, so the token save on the block's exit still lands straight
            # after the last GOG call that could rotate it. Games go first, so a DLC's
            # base game is already imported when the DLC is matched below.
            dlc_result: dict[str, Any] = {"total": 0}
            try:
                owned_dlc = await gog_client.get_owned_dlc({game.product_id for game in owned_games})
                owned_games = [*owned_games, *owned_dlc]
                dlc_result["total"] = len(owned_dlc)
            except Exception as exc:  # noqa: BLE001 - see comment above
                dlc_result["error"] = str(exc)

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
        # store_import.match_candidates — the shared pipeline for every store).
        if candidates:
            succeeded, phase2_failures = await store_import.match_candidates(
                db,
                session_factory,
                igdb_client,
                candidates,
                gog_repository,
                EXTERNAL_SOURCE_GOG,
                succeeded,
                report_progress,
            )
            failures.extend(phase2_failures)

        result: dict[str, Any] = {
            "total": len(owned_games),
            "succeeded": succeeded,
            "failed": len(failures),
            "failures": failures,
            "dlc": dlc_result,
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

async def _import_wishlist(
    db: Session,
    session_factory: Callable[[], Session],
    igdb_client: IGDBClient,
    report_progress: Callable[[int, int], None],
    owned_product_ids: set[int],
) -> dict[str, Any]:
    """Fetches + caches + IGDB-matches the user's GOG wishlist — same two phases as
    the owned import, through the shared store_import.match_candidates. GOG's wishlist has ids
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
        succeeded, phase2_failures = await store_import.match_candidates(
            db,
            session_factory,
            igdb_client,
            candidates,
            gog_wishlist_repository,
            EXTERNAL_SOURCE_GOG,
            succeeded,
            report_progress,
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
