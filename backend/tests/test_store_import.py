"""Direct tests for the shared store-import pipeline (finding #23): the resolve ->
match -> link helpers every store's import job now runs through. The per-store job
suites (test_steam_jobs, test_gog_jobs, test_epic_jobs) prove each store still
imports end to end; these pin the shared pieces themselves."""

from types import SimpleNamespace

from sqlalchemy.exc import IntegrityError

from app.models.catalog import Game, GameCategory
from app.models.steam import SteamLibraryEntry
from app.repositories import steam_repository
from app.services import game_service, store_import
from app.services.igdb_client import EXTERNAL_SOURCE_STEAM


def _seed_game(db_session, igdb_id: int, name: str) -> Game:
    game = Game(igdb_id=igdb_id, name=name, slug=name.lower().replace(" ", "-"), category=GameCategory.MAIN_GAME)
    db_session.add(game)
    db_session.commit()
    return game


def _fake_igdb_client(*, batch=None, single=None):
    """A stub IGDB client. batch(source, uids) and single(source, uid) default to
    resolving nothing; pass callables to control them per test."""
    return SimpleNamespace(
        get_igdb_ids_for_external=batch or (lambda source, uids: {}),
        get_igdb_id_for_external=single or (lambda source, uid: None),
    )


async def test_resolve_igdb_ids_falls_back_per_game_when_a_batch_fails():
    seen_sources: list[int] = []

    async def failing_batch(source, uids):
        seen_sources.append(source)
        raise RuntimeError("IGDB request failed")

    async def single(source, uid):
        if uid == "2":
            raise RuntimeError("IGDB request failed")
        return 101

    resolved, failed = await store_import.resolve_igdb_ids(
        _fake_igdb_client(batch=failing_batch, single=single), EXTERNAL_SOURCE_STEAM, [1, 2]
    )

    assert seen_sources == [EXTERNAL_SOURCE_STEAM]
    assert resolved == {1: 101}
    assert failed == {2: "IGDB request failed"}


async def test_resolve_igdb_ids_skips_the_request_when_empty():
    async def exploding_batch(source, uids):
        raise AssertionError("must not be called")

    resolved, failed = await store_import.resolve_igdb_ids(
        _fake_igdb_client(batch=exploding_batch), EXTERNAL_SOURCE_STEAM, []
    )

    assert (resolved, failed) == ({}, {})


async def test_match_to_igdb_returns_the_existing_game_without_importing(db_session, monkeypatch):
    game = _seed_game(db_session, igdb_id=233, name="Half-Life 2")

    async def exploding_import(db, igdb_client, igdb_id):
        raise AssertionError("must not be called")

    monkeypatch.setattr(game_service, "import_game_from_igdb", exploding_import)

    assert await store_import.match_to_igdb(db_session, _fake_igdb_client(), 233) == game.id


async def test_match_to_igdb_imports_a_missing_game(db_session, monkeypatch):
    async def fake_import(db, igdb_client, igdb_id):
        game = _seed_game(db, igdb_id=igdb_id, name="New Game")
        return SimpleNamespace(game=game)

    monkeypatch.setattr(game_service, "import_game_from_igdb", fake_import)

    game_id = await store_import.match_to_igdb(db_session, _fake_igdb_client(), 444)

    assert db_session.get(Game, game_id) is not None
    assert db_session.get(Game, game_id).igdb_id == 444


async def test_match_to_igdb_recovers_when_a_concurrent_import_wins_the_race(db_session, monkeypatch):
    # The winner commits the game, then this session's upsert trips the unique
    # igdb_id — the match must re-read and return the winner's row, not fail.
    async def racing_import(db, igdb_client, igdb_id):
        _seed_game(db, igdb_id=igdb_id, name="Raced Game")
        raise IntegrityError("insert", {}, Exception("duplicate key"))

    monkeypatch.setattr(game_service, "import_game_from_igdb", racing_import)

    game_id = await store_import.match_to_igdb(db_session, _fake_igdb_client(), 555)

    assert db_session.get(Game, game_id) is not None
    assert db_session.get(Game, game_id).igdb_id == 555


async def test_match_candidates_links_entries_through_the_shared_pipeline(db_session, monkeypatch):
    game = _seed_game(db_session, igdb_id=233, name="Half-Life 2")
    db_session.add(SteamLibraryEntry(steam_app_id=220, steam_name="Half-Life 2"))
    db_session.commit()

    async def fake_batch(source, uids):
        assert source == EXTERNAL_SOURCE_STEAM
        return {220: 233}

    progress: list[tuple[int, int]] = []
    succeeded, failures = await store_import.match_candidates(
        db_session,
        lambda: db_session,
        _fake_igdb_client(batch=fake_batch),
        [(220, "Half-Life 2", None)],
        steam_repository,
        EXTERNAL_SOURCE_STEAM,
        1,
        lambda current, total: progress.append((current, total)),
    )

    assert (succeeded, failures) == (1, [])
    assert steam_repository.get_entry(db_session, 220).game_id == game.id
    assert progress == [(1, 1)]


async def test_match_candidates_keeps_steam_wishlist_failures_nameless(db_session):
    # The preserved shape: Steam wishlist failures carry no gameName (GetWishlist
    # gives no names), even though the candidates carry the stored name.
    async def failing_batch(source, uids):
        raise RuntimeError("IGDB is down")

    async def failing_single(source, uid):
        raise RuntimeError("IGDB is down")

    succeeded, failures = await store_import.match_candidates(
        db_session,
        lambda: db_session,
        _fake_igdb_client(batch=failing_batch, single=failing_single),
        [(220, "Half-Life 2", None)],
        steam_repository,
        EXTERNAL_SOURCE_STEAM,
        1,
        lambda current, total: None,
        include_game_name_in_failures=False,
    )

    assert succeeded == 0
    assert failures == [{"gameId": 220, "error": "IGDB is down"}]
