"""Shared store-import pipeline (review finding #23): resolve -> match -> link.

Steam, GOG (owned + wishlist) and — for the import-or-get step — Epic used to
carry their own copies of this pipeline, and they had already drifted: the
phase-2 session race (#1) had to be fixed in three places. The pipeline is
parameterised by the store's IGDB external_game_source and by the entry
repository module; all four store repositories expose the same functions
(get_entry, get_entry_by_game_id, set_game_id, list_all_entries).

Kept store-specific, on purpose:
- Epic's matching is title-leg based (uids, then Epic names raw/normalized,
  then main-games-table names) and only ever touches currently-unlinked
  entries, so it keeps its own _match_batch — it shares only match_to_igdb
  (via _local_game_id, which keeps its 0.5 s import pace).
- Steam's wishlist failures carry no gameName (GetWishlist gives no names);
  match_candidates preserves that with include_game_name_in_failures=False.
"""

import asyncio
from collections.abc import Callable
from types import ModuleType
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.catalog import Game
from app.repositories import game_repository
from app.services import game_service
from app.services.igdb_client import IGDBClient
from app.services.sync_manual_match import find_unique_manual_game

# Same pacing as the old per-store jobs: IGDB's free tier allows 4 requests/
# second, and IGDBClient rate-limits request starts to that, so matching can
# run more imports concurrently without tripping 429s. Phase 1 needs no pacing
# at all: it only upserts rows locally and makes no API calls.
_IGDB_MATCH_CONCURRENCY = 8
# external_games lookups are batched into one query per chunk instead of one per game.
_IGDB_LOOKUP_BATCH_SIZE = 50


async def resolve_igdb_ids(
    igdb_client: IGDBClient, source: int, store_ids: list[int]
) -> tuple[dict[int, int], dict[int, str]]:
    """Store ids to IGDB ids, in batches. Returns (resolved, failed): an id absent from
    resolved simply has no IGDB match, while a failed id maps to its lookup error — the
    caller records those as failures, the way a per-game lookup failure used to be. A
    failed batch falls back to one lookup per game in it, so one bad id can't sink the
    whole chunk."""
    resolved: dict[int, int] = {}
    failed: dict[int, str] = {}
    for start in range(0, len(store_ids), _IGDB_LOOKUP_BATCH_SIZE):
        chunk = store_ids[start : start + _IGDB_LOOKUP_BATCH_SIZE]
        try:
            resolved.update(await igdb_client.get_igdb_ids_for_external(source, chunk))
        except Exception:
            for store_id in chunk:
                try:
                    igdb_id = await igdb_client.get_igdb_id_for_external(source, str(store_id))
                    if igdb_id is not None:
                        resolved[store_id] = igdb_id
                except Exception as exc:
                    failed[store_id] = str(exc)
    return resolved, failed


async def match_to_igdb(
    db: Session, igdb_client: IGDBClient, igdb_id: int, *, pace_before_import: float = 0.0
) -> int:
    """Imports the IGDB game (and its hierarchical DLC/expansion/pack children) if it
    isn't already in VGT, and returns its local Game id. The caller resolves the store
    id to igdb_id first (batched, see resolve_igdb_ids). pace_before_import sleeps
    before a real import only — Epic paces imports at 0.5 s; Steam/GOG pass 0."""
    game = game_repository.get_game_by_igdb_id(db, igdb_id)
    if game is None:
        try:
            if pace_before_import:
                await asyncio.sleep(pace_before_import)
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


def _failure(store_id: int, name: str, error: str, include_name: bool) -> dict[str, Any]:
    """One failure dict. Steam's wishlist omits gameName (GetWishlist gives no names),
    so include_name=False preserves that shape; every other store includes it."""
    failure: dict[str, Any] = {"gameId": store_id}
    if include_name:
        failure["gameName"] = name
    failure["error"] = error
    return failure


async def match_candidates(
    db: Session,
    session_factory: Callable[[], Session],
    igdb_client: IGDBClient,
    candidates: list[tuple[int, str, int | None]],
    repository: ModuleType,
    source: int,
    succeeded: int,
    report_progress: Callable[[int, int], None],
    *,
    include_game_name_in_failures: bool = True,
    concurrency: int = _IGDB_MATCH_CONCURRENCY,
) -> tuple[int, list[dict[str, Any]]]:
    """Full IGDB re-check of every candidate concurrently: (store id, name, current
    linked game id or None). Lookups are batched first (one query per 50 ids instead
    of one per game); only the imports run concurrently, capped by `concurrency` with
    IGDBClient's own rate limiting keeping request starts at the free tier's 4/second.
    Progress is reported per checked game. Returns the updated succeeded count and the
    failures list.

    Only IGDB-sourced links are revisited. A link to a custom game (no igdb_id) is
    the user's explicit choice and is never overwritten, and a mapping that vanished
    never unmatches a good link. A lookup failure for an already-linked game is
    best-effort only: the existing link and the fresh cache stay valid, so it neither
    fails the import nor appears in failures. Only unmatched games lose anything."""
    failures: list[dict[str, Any]] = []
    name_by_store_id = {store_id: name for store_id, name, _ in candidates}
    current_game_by_store_id = {store_id: game_id for store_id, _, game_id in candidates}
    resolved, lookup_failed = await resolve_igdb_ids(
        igdb_client, source, [store_id for store_id, _, _ in candidates]
    )
    for store_id, error in lookup_failed.items():
        if current_game_by_store_id[store_id] is None:
            succeeded -= 1
            failures.append(
                _failure(store_id, name_by_store_id[store_id], error, include_game_name_in_failures)
            )
    # Current IGDB id of each already-linked game, in one query — the re-link
    # decision below compares against it.
    linked_game_ids = {game_id for game_id in current_game_by_store_id.values() if game_id is not None}
    igdb_by_game_id: dict[int, int | None] = {}
    if linked_game_ids:
        rows = db.execute(select(Game.id, Game.igdb_id).where(Game.id.in_(linked_game_ids))).all()
        igdb_by_game_id = dict(rows)
    # Game ids already linked by some entry in this table — the name fallback must never
    # point a second entry at one of them (see sync_manual_match).
    table_linked_game_ids = {
        entry.game_id for entry in repository.list_all_entries(db) if entry.game_id is not None
    }
    semaphore = asyncio.Semaphore(concurrency)
    matched = 0

    async def _match_one(store_id: int, game_name: str, current_game_id: int | None) -> None:
        nonlocal succeeded, matched
        async with semaphore:
            # One session per match: the run's session is not safe for concurrent use,
            # so one task's rollback() used to be able to wipe another task's in-flight
            # import (and a commit could land another task's half-finished upsert).
            # HTTP stays concurrent — only each task's DB work moves onto its own session.
            task_db = session_factory()
            try:
                igdb_id = resolved.get(store_id)
                if current_game_id is None:
                    if igdb_id is not None:
                        game_id = await match_to_igdb(task_db, igdb_client, igdb_id)
                    elif store_id in lookup_failed:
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
                    game_id = await match_to_igdb(task_db, igdb_client, igdb_id)
                entry = repository.get_entry(task_db, store_id)
                if entry is not None:
                    repository.set_game_id(task_db, entry, game_id)
                    task_db.commit()
            except Exception as exc:  # noqa: BLE001 - one bad match must not abort the batch
                task_db.rollback()
                if current_game_id is None:
                    # Phase 1 already counted this game as succeeded — a Phase 2 IGDB
                    # failure means the import actually failed for it.
                    succeeded -= 1
                    failures.append(
                        _failure(store_id, game_name, str(exc), include_game_name_in_failures)
                    )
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

    await asyncio.gather(*(_match_one(store_id, name, game_id) for store_id, name, game_id in candidates))
    return succeeded, failures
