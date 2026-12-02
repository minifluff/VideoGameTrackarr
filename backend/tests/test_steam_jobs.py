import asyncio
from datetime import UTC, datetime
from types import SimpleNamespace

import pytest
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models.catalog import Game, GameCategory
from app.models.library import GameProgress, LibraryItem, LibraryStatus
from app.models.steam import SteamLibraryEntry, SteamWishlistEntry
from app.repositories import steam_repository, steam_wishlist_repository
from app.services import steam_jobs
from app.services.igdb_client import IGDBClient
from app.services.steam_client import SteamClient, SteamOwnedGame, SteamWishlistItem


def _configure_steam(monkeypatch, test_user, db_session, steam_id_64="76561197960287930"):
    test_user.steam_id_64 = steam_id_64
    db_session.commit()
    monkeypatch.setattr(get_settings(), "steam_api_key", "test-steam-key")

    # Defaults every test to an empty wishlist so it never makes a real network call to
    # Steam's wishlist API — tests that actually care about wishlist behavior override this.
    async def fake_get_wishlist(self, steam_id_64):
        return []

    monkeypatch.setattr(SteamClient, "get_wishlist", fake_get_wishlist)


def _seed_game(db_session, igdb_id: int, name: str) -> Game:
    game = Game(igdb_id=igdb_id, name=name, slug=name.lower().replace(" ", "-"), category=GameCategory.MAIN_GAME)
    db_session.add(game)
    db_session.commit()
    return game


def test_run_requires_steam_configuration(db_session, test_user, monkeypatch):
    # Neither steam_api_key nor test_user.steam_id_64 is set.

    with pytest.raises(steam_jobs.SteamNotConfiguredError):
        steam_jobs.run(lambda: db_session)


def test_run_raises_on_a_private_profile(db_session, test_user, monkeypatch):
    _configure_steam(monkeypatch, test_user, db_session)

    async def fake_get_owned_games(self, steam_id_64):
        return None

    monkeypatch.setattr(SteamClient, "get_owned_games", fake_get_owned_games)

    with pytest.raises(steam_jobs.SteamProfilePrivateError):
        steam_jobs.run(lambda: db_session)


def test_run_phase2_rollback_in_one_match_does_not_wipe_another_match(db_session, test_user, monkeypatch):
    # Regression test for the shared-Session phase-2 bug: phase 2 used to run up to
    # 8 _match_one coroutines on the run's single Session, so one task's rollback()
    # could wipe another task's in-flight import. Each match now gets its own
    # session from the factory, so the failing match's rollback is isolated. The
    # factory must hand out a fresh session per call, like production's SessionLocal —
    # the tests' usual `lambda: db_session` shares one session.
    _configure_steam(monkeypatch, test_user, db_session)

    async def fake_get_owned_games(self, steam_id_64):
        return [
            SteamOwnedGame(app_id=1, name="Good Game", playtime_minutes=10, last_played_at=None),
            SteamOwnedGame(app_id=2, name="Bad Game", playtime_minutes=20, last_played_at=None),
        ]

    async def fake_get_igdb_ids(self, source, steam_app_ids):
        return {1: 101, 2: 202}

    async def fake_import(db, igdb_client, igdb_id):
        # Mirrors import_game_from_igdb's contract: writes the game via the passed
        # session, commits once internally, returns an object with .game. The await
        # between the flush and the commit stands in for the real import's IGDB
        # awaits — the point is that the import is in flight, with uncommitted work
        # on its session, while the other match fails.
        if igdb_id == 202:
            raise RuntimeError("IGDB import failed")
        game = Game(igdb_id=igdb_id, name="Good Game", slug="good-game", category=GameCategory.MAIN_GAME)
        db.add(game)
        db.flush()
        await asyncio.sleep(0)  # yield so the failing match runs mid-import
        db.commit()
        return SimpleNamespace(game=game)

    monkeypatch.setattr(SteamClient, "get_owned_games", fake_get_owned_games)
    monkeypatch.setattr(IGDBClient, "get_igdb_ids_for_external", fake_get_igdb_ids)
    monkeypatch.setattr("app.services.game_service.import_game_from_igdb", fake_import)

    result = steam_jobs.run(lambda: Session(bind=db_session.bind))

    assert result["total"] == 2
    assert result["succeeded"] == 1
    assert result["failed"] == 1
    assert result["failures"] == [{"gameId": 2, "gameName": "Bad Game", "error": "IGDB import failed"}]
    db_session.expire_all()
    entry = steam_repository.get_entry(db_session, 1)
    assert entry.game_id is not None
    # The link must point at a game row that actually survived — on the old shared
    # session the other match's rollback wiped the flushed insert, so the entry
    # would point at a game id with no row behind it.
    assert db_session.get(Game, entry.game_id) is not None
    assert db_session.get(Game, entry.game_id).igdb_id == 101
    assert steam_repository.get_entry(db_session, 2).game_id is None  # bad game stays cached, unmatched


def test_run_never_writes_progress_for_an_already_owned_game(db_session, test_user, seed_platform, monkeypatch):
    # Import is fetch + cache + match only — applying Steam's data to VGT is always a
    # separate, explicit action (steam_service.sync_entries), never automatic.
    game = _seed_game(db_session, igdb_id=233, name="Half-Life 2")
    game_id = game.id  # captured before run() below closes db_session
    db_session.add(LibraryItem(game_id=game.id, platform_id=seed_platform.id, status=LibraryStatus.OWNED))
    db_session.commit()
    _configure_steam(monkeypatch, test_user, db_session)

    async def fake_get_owned_games(self, steam_id_64):
        return [
            SteamOwnedGame(
                app_id=220, name="Half-Life 2", playtime_minutes=754, last_played_at=datetime(2026, 1, 1, tzinfo=UTC)
            )
        ]

    async def fake_get_igdb_ids(self, source, steam_app_ids):
        assert steam_app_ids == [220]
        return {220: 233}

    monkeypatch.setattr(SteamClient, "get_owned_games", fake_get_owned_games)
    monkeypatch.setattr(IGDBClient, "get_igdb_ids_for_external", fake_get_igdb_ids)

    result = steam_jobs.run(lambda: db_session)

    assert result == {
        "total": 1,
        "succeeded": 1,
        "failed": 0,
        "failures": [],
        "wishlist": {"total": 0, "succeeded": 0, "failed": 0, "failures": []},
    }
    assert db_session.query(GameProgress).filter_by(game_id=game_id).count() == 0
    entry = steam_repository.get_entry(db_session, 220)
    assert entry.game_id == game_id
    assert entry.steam_playtime_minutes == 754  # the cache still updates, just not GameProgress


def test_run_caches_the_match_for_an_untracked_game(db_session, test_user, monkeypatch):
    game = _seed_game(db_session, igdb_id=233, name="Half-Life 2")
    game_id = game.id  # captured before run() below closes db_session
    _configure_steam(monkeypatch, test_user, db_session)

    async def fake_get_owned_games(self, steam_id_64):
        return [SteamOwnedGame(app_id=220, name="Half-Life 2", playtime_minutes=754, last_played_at=None)]

    async def fake_get_igdb_ids(self, source, steam_app_ids):
        return {220: 233}

    monkeypatch.setattr(SteamClient, "get_owned_games", fake_get_owned_games)
    monkeypatch.setattr(IGDBClient, "get_igdb_ids_for_external", fake_get_igdb_ids)

    result = steam_jobs.run(lambda: db_session)

    assert result["succeeded"] == 1
    assert db_session.query(GameProgress).filter_by(game_id=game_id).count() == 0
    entry = steam_repository.get_entry(db_session, 220)
    assert entry.game_id == game_id  # matched and cached, ready for the Steam Sync page


def test_run_isolates_a_per_game_failure(db_session, test_user, monkeypatch):
    _configure_steam(monkeypatch, test_user, db_session)

    async def fake_get_owned_games(self, steam_id_64):
        return [
            SteamOwnedGame(app_id=1, name="Good Game", playtime_minutes=10, last_played_at=None),
            SteamOwnedGame(app_id=2, name="Bad Game", playtime_minutes=20, last_played_at=None),
        ]

    # The batched lookup fails for the whole chunk, so the job falls back to one
    # lookup per game — where app 2's lookup raises, exactly as before.
    async def fake_get_igdb_ids(self, source, steam_app_ids):
        raise RuntimeError("IGDB request failed")

    async def fake_get_igdb_id(self, source, steam_app_id):
        # The shared resolver passes the uid as a string (get_igdb_id_for_external
        # takes uid: str) — compare as one, like the real client would.
        if steam_app_id == "2":
            raise RuntimeError("IGDB request failed")
        return None  # unmatched is fine for "Good Game" — just proves it isn't skipped

    monkeypatch.setattr(SteamClient, "get_owned_games", fake_get_owned_games)
    monkeypatch.setattr(IGDBClient, "get_igdb_ids_for_external", fake_get_igdb_ids)
    monkeypatch.setattr(IGDBClient, "get_igdb_id_for_external", fake_get_igdb_id)

    result = steam_jobs.run(lambda: db_session)

    assert result["total"] == 2
    assert result["succeeded"] == 1
    assert result["failed"] == 1
    assert result["failures"] == [{"gameId": 2, "gameName": "Bad Game", "error": "IGDB request failed"}]
    assert steam_repository.get_entry(db_session, 1) is not None  # good game still cached


def test_run_skips_matching_for_an_ignored_entry(db_session, test_user, monkeypatch):
    db_session.add(SteamLibraryEntry(steam_app_id=220, steam_name="Half-Life 2", dismissed=True))
    db_session.commit()
    _configure_steam(monkeypatch, test_user, db_session)

    match_calls = []

    async def fake_get_owned_games(self, steam_id_64):
        return [SteamOwnedGame(app_id=220, name="Half-Life 2", playtime_minutes=754, last_played_at=None)]

    async def fake_get_igdb_ids(self, source, steam_app_ids):
        match_calls.extend(steam_app_ids)
        return {220: 233}

    monkeypatch.setattr(SteamClient, "get_owned_games", fake_get_owned_games)
    monkeypatch.setattr(IGDBClient, "get_igdb_ids_for_external", fake_get_igdb_ids)

    steam_jobs.run(lambda: db_session)

    assert match_calls == []  # an ignored entry is never re-matched


async def _empty_owned_games(self, steam_id_64):
    return []


def test_run_caches_and_matches_a_new_wishlist_item(db_session, test_user, monkeypatch):
    game = _seed_game(db_session, igdb_id=233, name="Half-Life 2")
    game_id = game.id  # captured before run() below closes db_session
    _configure_steam(monkeypatch, test_user, db_session)

    async def fake_get_wishlist(self, steam_id_64):
        return [SteamWishlistItem(app_id=220, added_at=datetime(2026, 1, 1, tzinfo=UTC))]

    async def fake_get_igdb_ids(self, source, steam_app_ids):
        assert steam_app_ids == [220]
        return {220: 233}

    monkeypatch.setattr(SteamClient, "get_owned_games", _empty_owned_games)
    monkeypatch.setattr(SteamClient, "get_wishlist", fake_get_wishlist)
    monkeypatch.setattr(IGDBClient, "get_igdb_ids_for_external", fake_get_igdb_ids)

    result = steam_jobs.run(lambda: db_session)

    assert result["wishlist"] == {"total": 1, "succeeded": 1, "failed": 0, "failures": []}
    entry = steam_wishlist_repository.get_entry(db_session, 220)
    assert entry.game_id == game_id
    assert entry.steam_name == "Steam App 220"  # GetWishlist gives no name, see SteamClient.get_wishlist


def test_run_keeps_an_existing_wishlist_name_instead_of_reverting_to_the_placeholder(
    db_session, test_user, monkeypatch
):
    db_session.add(SteamWishlistEntry(steam_app_id=220, steam_name="Half-Life 2 (Custom Name)"))
    db_session.commit()
    _configure_steam(monkeypatch, test_user, db_session)

    async def fake_get_wishlist(self, steam_id_64):
        return [SteamWishlistItem(app_id=220, added_at=None)]

    monkeypatch.setattr(SteamClient, "get_owned_games", _empty_owned_games)
    monkeypatch.setattr(SteamClient, "get_wishlist", fake_get_wishlist)

    steam_jobs.run(lambda: db_session)

    entry = steam_wishlist_repository.get_entry(db_session, 220)
    assert entry.steam_name == "Half-Life 2 (Custom Name)"


def test_run_skips_matching_for_a_dismissed_wishlist_entry(db_session, test_user, monkeypatch):
    db_session.add(SteamWishlistEntry(steam_app_id=220, steam_name="Half-Life 2", dismissed=True))
    db_session.commit()
    _configure_steam(monkeypatch, test_user, db_session)

    match_calls = []

    async def fake_get_wishlist(self, steam_id_64):
        return [SteamWishlistItem(app_id=220, added_at=None)]

    async def fake_get_igdb_ids(self, source, steam_app_ids):
        match_calls.extend(steam_app_ids)
        return {220: 233}

    monkeypatch.setattr(SteamClient, "get_owned_games", _empty_owned_games)
    monkeypatch.setattr(SteamClient, "get_wishlist", fake_get_wishlist)
    monkeypatch.setattr(IGDBClient, "get_igdb_ids_for_external", fake_get_igdb_ids)

    steam_jobs.run(lambda: db_session)

    assert match_calls == []


def test_run_isolates_a_wishlist_failure_from_the_owned_games_result(db_session, test_user, monkeypatch):
    _configure_steam(monkeypatch, test_user, db_session)

    async def fake_get_owned_games(self, steam_id_64):
        return [SteamOwnedGame(app_id=1, name="Good Game", playtime_minutes=10, last_played_at=None)]

    async def failing_get_wishlist(self, steam_id_64):
        raise RuntimeError("wishlist request failed")

    async def fake_get_igdb_ids(self, source, steam_app_ids):
        return {}

    monkeypatch.setattr(SteamClient, "get_owned_games", fake_get_owned_games)
    monkeypatch.setattr(SteamClient, "get_wishlist", failing_get_wishlist)
    monkeypatch.setattr(IGDBClient, "get_igdb_ids_for_external", fake_get_igdb_ids)

    result = steam_jobs.run(lambda: db_session)

    assert result["succeeded"] == 1  # owned-games import still completed
    assert result["wishlist"]["error"] == "wishlist request failed"


def test_run_relinks_an_already_matched_game_when_igdb_mapping_changes(db_session, test_user, monkeypatch):
    # Full check: a matched entry is re-checked on every import, so when IGDB's
    # Steam mapping moves to a different game, the link follows it.
    old_game = _seed_game(db_session, igdb_id=233, name="Half-Life 2")
    new_game = _seed_game(db_session, igdb_id=444, name="Half-Life 2 Remastered")
    new_game_id = new_game.id  # captured before run() below closes db_session
    db_session.add(SteamLibraryEntry(steam_app_id=220, steam_name="Half-Life 2", game_id=old_game.id))
    db_session.commit()
    _configure_steam(monkeypatch, test_user, db_session)

    async def fake_get_owned_games(self, steam_id_64):
        return [SteamOwnedGame(app_id=220, name="Half-Life 2", playtime_minutes=10, last_played_at=None)]

    async def fake_get_igdb_ids(self, source, steam_app_ids):
        return {220: 444}

    monkeypatch.setattr(SteamClient, "get_owned_games", fake_get_owned_games)
    monkeypatch.setattr(IGDBClient, "get_igdb_ids_for_external", fake_get_igdb_ids)

    steam_jobs.run(lambda: db_session)

    assert steam_repository.get_entry(db_session, 220).game_id == new_game_id


def test_run_keeps_an_already_matched_game_when_mapping_unchanged(db_session, test_user, monkeypatch):
    game = _seed_game(db_session, igdb_id=233, name="Half-Life 2")
    game_id = game.id  # captured before run() below closes db_session
    db_session.add(SteamLibraryEntry(steam_app_id=220, steam_name="Half-Life 2", game_id=game.id))
    db_session.commit()
    _configure_steam(monkeypatch, test_user, db_session)

    async def fake_get_owned_games(self, steam_id_64):
        return [SteamOwnedGame(app_id=220, name="Half-Life 2", playtime_minutes=10, last_played_at=None)]

    async def fake_get_igdb_ids(self, source, steam_app_ids):
        return {220: 233}

    monkeypatch.setattr(SteamClient, "get_owned_games", fake_get_owned_games)
    monkeypatch.setattr(IGDBClient, "get_igdb_ids_for_external", fake_get_igdb_ids)

    result = steam_jobs.run(lambda: db_session)

    assert result["failed"] == 0
    assert steam_repository.get_entry(db_session, 220).game_id == game_id


def test_run_never_overwrites_a_custom_link(db_session, test_user, monkeypatch):
    # A link to a manually-added game (no igdb_id) is the user's explicit choice —
    # the full check must not replace it even when IGDB now has a mapping.
    custom = Game(igdb_id=None, name="My Custom Game", slug="my-custom-game", category=GameCategory.MAIN_GAME)
    db_session.add(custom)
    db_session.commit()
    custom_id = custom.id  # captured before run() below closes db_session
    db_session.add(SteamLibraryEntry(steam_app_id=220, steam_name="Half-Life 2", game_id=custom.id))
    db_session.commit()
    _configure_steam(monkeypatch, test_user, db_session)

    async def fake_get_owned_games(self, steam_id_64):
        return [SteamOwnedGame(app_id=220, name="Half-Life 2", playtime_minutes=10, last_played_at=None)]

    async def fake_get_igdb_ids(self, source, steam_app_ids):
        return {220: 233}

    monkeypatch.setattr(SteamClient, "get_owned_games", fake_get_owned_games)
    monkeypatch.setattr(IGDBClient, "get_igdb_ids_for_external", fake_get_igdb_ids)

    steam_jobs.run(lambda: db_session)

    assert steam_repository.get_entry(db_session, 220).game_id == custom_id


def test_run_relinks_a_matched_wishlist_item_when_mapping_changes(db_session, test_user, monkeypatch):
    old_game = _seed_game(db_session, igdb_id=233, name="Half-Life 2")
    new_game = _seed_game(db_session, igdb_id=444, name="Half-Life 2 Remastered")
    new_game_id = new_game.id  # captured before run() below closes db_session
    db_session.add(SteamWishlistEntry(steam_app_id=220, steam_name="Half-Life 2", game_id=old_game.id))
    db_session.commit()
    _configure_steam(monkeypatch, test_user, db_session)

    async def fake_get_wishlist(self, steam_id_64):
        return [SteamWishlistItem(app_id=220, added_at=None)]

    async def fake_get_igdb_ids(self, source, steam_app_ids):
        return {220: 444}

    monkeypatch.setattr(SteamClient, "get_owned_games", _empty_owned_games)
    monkeypatch.setattr(SteamClient, "get_wishlist", fake_get_wishlist)
    monkeypatch.setattr(IGDBClient, "get_igdb_ids_for_external", fake_get_igdb_ids)

    steam_jobs.run(lambda: db_session)

    assert steam_wishlist_repository.get_entry(db_session, 220).game_id == new_game_id


def test_run_wishlist_failures_carry_no_game_name(db_session, test_user, monkeypatch):
    # Steam's wishlist failures never had a gameName (GetWishlist gives no names) —
    # the shared match helper preserves that shape even though the candidates carry
    # the stored name. The owned-games failures above still include it.
    _configure_steam(monkeypatch, test_user, db_session)

    async def fake_get_wishlist(self, steam_id_64):
        return [SteamWishlistItem(app_id=220, added_at=None)]

    async def failing_batch(self, source, steam_app_ids):
        raise RuntimeError("IGDB is down")

    async def failing_single(self, source, steam_app_id):
        raise RuntimeError("IGDB is down")

    monkeypatch.setattr(SteamClient, "get_owned_games", _empty_owned_games)
    monkeypatch.setattr(SteamClient, "get_wishlist", fake_get_wishlist)
    monkeypatch.setattr(IGDBClient, "get_igdb_ids_for_external", failing_batch)
    monkeypatch.setattr(IGDBClient, "get_igdb_id_for_external", failing_single)

    result = steam_jobs.run(lambda: db_session)

    assert result["wishlist"]["failed"] == 1
    assert result["wishlist"]["failures"] == [{"gameId": 220, "error": "IGDB is down"}]
