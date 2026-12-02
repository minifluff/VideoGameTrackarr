"""Name fallback for sync matching (see app/services/sync_manual_match.py).

A store entry whose IGDB mapping fails links to a lone hand-added game with the same
(normalized) name instead of staying "No catalog match" — per service, plus the
shared helper unit-tested directly.
"""

from datetime import UTC, datetime

import pytest

from app.core.config import get_settings
from app.models.catalog import Game, GameAlternativeName, GameCategory
from app.models.epic import EpicLibraryEntry
from app.models.steam import SteamLibraryEntry, SteamWishlistEntry
from app.repositories import epic_repository, gog_repository, steam_repository, steam_wishlist_repository
from app.services import epic_jobs, gog_jobs, steam_jobs, steam_service
from app.services.epic_client import EpicClient, EpicOwnedGame
from app.services.gog_client import GogClient, GogOwnedGame
from app.services.igdb_client import EXTERNAL_SOURCE_GOG, IGDBClient
from app.services.steam_client import SteamClient, SteamOwnedGame, SteamWishlistItem
from app.services.sync_manual_match import find_unique_manual_game


def _manual_game(db_session, name: str, slug: str) -> Game:
    game = Game(igdb_id=None, name=name, slug=slug, category=GameCategory.MAIN_GAME)
    db_session.add(game)
    db_session.commit()
    return game


def _igdb_game(db_session, igdb_id: int, name: str) -> Game:
    game = Game(igdb_id=igdb_id, name=name, slug=name.lower().replace(" ", "-"), category=GameCategory.MAIN_GAME)
    db_session.add(game)
    db_session.commit()
    return game


# ---------------------------------------------------------------------------
# The shared helper, unit-tested directly.
# ---------------------------------------------------------------------------


def test_helper_finds_a_lone_manual_game_by_exact_name(db_session):
    game = _manual_game(db_session, "Hades", "hades")

    assert find_unique_manual_game(db_session, "Hades") is game


def test_helper_name_match_ignores_punctuation_case_spacing_and_accents(db_session):
    game = _manual_game(db_session, "Pokemon Lets Go", "pokemon-lets-go")

    assert find_unique_manual_game(db_session, "Pokémon: Let's Go!") is game
    assert find_unique_manual_game(db_session, "POKEMON  LETS GO") is game


def test_helper_two_manual_games_with_the_same_normalized_name_match_nothing(db_session):
    _manual_game(db_session, "Hades", "hades")
    _manual_game(db_session, "Hades!", "hades-2")

    assert find_unique_manual_game(db_session, "Hades") is None


def test_helper_no_candidate_matches_nothing(db_session):
    _manual_game(db_session, "Some Other Game", "some-other-game")

    assert find_unique_manual_game(db_session, "Hades") is None


def test_helper_an_igdb_linked_game_is_never_a_candidate(db_session):
    _igdb_game(db_session, igdb_id=100, name="Hades")

    assert find_unique_manual_game(db_session, "Hades") is None


def test_helper_an_igdb_linked_game_does_not_block_a_manual_namesake(db_session):
    _igdb_game(db_session, igdb_id=100, name="Hades")
    manual = _manual_game(db_session, "Hades", "hades-manual")

    assert find_unique_manual_game(db_session, "Hades") is manual


def test_helper_an_unlinked_game_matches_by_alternative_name(db_session):
    # A game whose IGDB link was removed keeps its alternative names (see
    # game_service.unlink_igdb), so "GTA 6" still finds it.
    game = _manual_game(db_session, "Grand Theft Auto VI", "grand-theft-auto-vi")
    db_session.add(GameAlternativeName(game_id=game.id, name="GTA 6"))
    db_session.commit()

    assert find_unique_manual_game(db_session, "GTA 6") is game
    assert find_unique_manual_game(db_session, "Grand Theft Auto VI") is game


def test_helper_an_excluded_game_is_not_a_candidate(db_session):
    game = _manual_game(db_session, "Hades", "hades")

    assert find_unique_manual_game(db_session, "Hades", exclude_game_ids={game.id}) is None


def test_helper_a_blank_name_matches_nothing(db_session):
    _manual_game(db_session, "Hades", "hades")

    assert find_unique_manual_game(db_session, "") is None
    assert find_unique_manual_game(db_session, "!!!") is None
    assert find_unique_manual_game(db_session, None) is None


def test_helper_a_substring_does_not_match(db_session):
    game = _manual_game(db_session, "Hades II", "hades-ii")

    # "Hades" must not auto-link the lone "Hades II" — only an exact
    # (normalized) name counts, so a wrong link needs a hand relink instead.
    assert find_unique_manual_game(db_session, "Hades") is None
    assert find_unique_manual_game(db_session, "Hades II") is game


# ---------------------------------------------------------------------------
# Steam import (owned).
# ---------------------------------------------------------------------------


def _configure_steam(monkeypatch, test_user, db_session, steam_id_64="76561197960287930"):
    test_user.steam_id_64 = steam_id_64
    db_session.commit()
    monkeypatch.setattr(get_settings(), "steam_api_key", "test-steam-key")

    async def fake_get_wishlist(self, steam_id_64):
        return []

    monkeypatch.setattr(SteamClient, "get_wishlist", fake_get_wishlist)


def _steam_owned(monkeypatch, games):
    async def fake_get_owned_games(self, steam_id_64):
        return games

    monkeypatch.setattr(SteamClient, "get_owned_games", fake_get_owned_games)


def _steam_igdb(monkeypatch, mapping):
    async def fake_get_igdb_ids(self, source, steam_app_ids):
        return {app_id: mapping[app_id] for app_id in steam_app_ids if app_id in mapping}

    monkeypatch.setattr(IGDBClient, "get_igdb_ids_for_external", fake_get_igdb_ids)


def test_steam_import_links_a_lone_manual_game(db_session, test_user, monkeypatch):
    game = _manual_game(db_session, "Hades", "hades")
    game_id = game.id  # captured before run() below closes db_session
    _configure_steam(monkeypatch, test_user, db_session)
    _steam_owned(monkeypatch, [SteamOwnedGame(app_id=1145360, name="Hades", playtime_minutes=0, last_played_at=None)])
    _steam_igdb(monkeypatch, {})

    result = steam_jobs.run(lambda: db_session)

    assert result["failed"] == 0
    assert steam_repository.get_entry(db_session, 1145360).game_id == game_id
    # The sync page now shows it linked (NEW — no Steam copy synced yet), not no_match.
    assert steam_service.list_entries(db_session)[0].status == steam_service.SteamEntryStatus.NEW


def test_steam_import_leaves_an_ambiguous_manual_name_unmatched(db_session, test_user, monkeypatch):
    _manual_game(db_session, "Hades", "hades")
    _manual_game(db_session, "Hades!", "hades-2")
    _configure_steam(monkeypatch, test_user, db_session)
    _steam_owned(monkeypatch, [SteamOwnedGame(app_id=1145360, name="Hades", playtime_minutes=0, last_played_at=None)])
    _steam_igdb(monkeypatch, {})

    steam_jobs.run(lambda: db_session)

    assert steam_repository.get_entry(db_session, 1145360).game_id is None


def test_steam_import_prefers_the_igdb_match_over_a_manual_namesake(db_session, test_user, monkeypatch):
    igdb_game = _igdb_game(db_session, igdb_id=100, name="Hades")
    igdb_game_id = igdb_game.id  # captured before run() below closes db_session
    _manual_game(db_session, "Hades", "hades-manual")
    _configure_steam(monkeypatch, test_user, db_session)
    _steam_owned(monkeypatch, [SteamOwnedGame(app_id=1145360, name="Hades", playtime_minutes=0, last_played_at=None)])
    _steam_igdb(monkeypatch, {1145360: 100})

    steam_jobs.run(lambda: db_session)

    assert steam_repository.get_entry(db_session, 1145360).game_id == igdb_game_id


def test_steam_import_leaves_an_already_linked_entry_alone(db_session, test_user, monkeypatch):
    manual = _manual_game(db_session, "Some Other Game", "some-other-game")
    manual_id = manual.id  # captured before run() below closes db_session
    db_session.add(SteamLibraryEntry(steam_app_id=1145360, steam_name="Hades", game_id=manual.id))
    db_session.commit()
    _configure_steam(monkeypatch, test_user, db_session)
    _steam_owned(monkeypatch, [SteamOwnedGame(app_id=1145360, name="Hades", playtime_minutes=0, last_played_at=None)])
    _steam_igdb(monkeypatch, {})

    steam_jobs.run(lambda: db_session)

    # Already linked (by hand, to a differently-named game) — the fallback only ever
    # runs for entries with no link at all.
    assert steam_repository.get_entry(db_session, 1145360).game_id == manual_id


def test_steam_import_skips_the_name_fallback_when_the_igdb_lookup_fails(db_session, test_user, monkeypatch):
    _manual_game(db_session, "Hades", "hades")
    _configure_steam(monkeypatch, test_user, db_session)
    _steam_owned(monkeypatch, [SteamOwnedGame(app_id=1145360, name="Hades", playtime_minutes=0, last_played_at=None)])

    async def failing_batch(self, source, steam_app_ids):
        raise RuntimeError("IGDB is down")

    async def failing_single(self, source, steam_app_id):
        raise RuntimeError("IGDB is down")

    monkeypatch.setattr(IGDBClient, "get_igdb_ids_for_external", failing_batch)
    monkeypatch.setattr(IGDBClient, "get_igdb_id_for_external", failing_single)

    result = steam_jobs.run(lambda: db_session)

    # The lookup error is still reported, and the entry stays unmatched — the fallback
    # only runs when IGDB definitively has no match, not on a lookup error.
    assert result["failed"] == 1
    assert steam_repository.get_entry(db_session, 1145360).game_id is None


def test_unlink_and_relink_still_work_after_a_name_link(db_session, test_user, monkeypatch):
    manual = _manual_game(db_session, "Hades", "hades")
    manual_id = manual.id  # captured before run() below closes db_session
    other = _manual_game(db_session, "Hades II", "hades-ii")
    other_id = other.id  # captured before run() below closes db_session
    _configure_steam(monkeypatch, test_user, db_session)
    _steam_owned(monkeypatch, [SteamOwnedGame(app_id=1145360, name="Hades", playtime_minutes=0, last_played_at=None)])
    _steam_igdb(monkeypatch, {})

    steam_jobs.run(lambda: db_session)
    assert steam_repository.get_entry(db_session, 1145360).game_id == manual_id

    unlinked = steam_service.unlink_entry(db_session, 1145360)
    assert unlinked.status == steam_service.SteamEntryStatus.NO_MATCH
    assert steam_repository.get_entry(db_session, 1145360).game_id is None

    relinked = steam_service.relink_entry(db_session, 1145360, other_id)
    assert relinked.status == steam_service.SteamEntryStatus.NEW
    assert steam_repository.get_entry(db_session, 1145360).game_id == other_id


# ---------------------------------------------------------------------------
# Steam wishlist import.
# ---------------------------------------------------------------------------


def test_steam_wishlist_import_links_a_lone_manual_game(db_session, test_user, monkeypatch):
    game = _manual_game(db_session, "Hades", "hades")
    game_id = game.id  # captured before run() below closes db_session
    # The wishlist entry already carries its real name (resolved by an earlier match
    # or custom add) — GetWishlist itself gives no name.
    db_session.add(SteamWishlistEntry(steam_app_id=1145360, steam_name="Hades"))
    db_session.commit()
    _configure_steam(monkeypatch, test_user, db_session)

    async def fake_get_owned_games(self, steam_id_64):
        return []

    async def fake_get_wishlist(self, steam_id_64):
        return [SteamWishlistItem(app_id=1145360, added_at=datetime(2026, 1, 1, tzinfo=UTC))]

    monkeypatch.setattr(SteamClient, "get_owned_games", fake_get_owned_games)
    monkeypatch.setattr(SteamClient, "get_wishlist", fake_get_wishlist)
    _steam_igdb(monkeypatch, {})

    result = steam_jobs.run(lambda: db_session)

    assert result["wishlist"]["failed"] == 0
    assert steam_wishlist_repository.get_entry(db_session, 1145360).game_id == game_id


# ---------------------------------------------------------------------------
# GOG import.
# ---------------------------------------------------------------------------


def _configure_gog(test_user, db_session):
    test_user.gog_refresh_token = "test-refresh-token"
    db_session.commit()


def test_gog_import_links_a_lone_manual_game(db_session, test_user, monkeypatch):
    game = _manual_game(db_session, "The Witcher 3", "the-witcher-3")
    game_id = game.id  # captured before run() below closes db_session
    _configure_gog(test_user, db_session)

    async def fake_get_owned_library(self):
        return [GogOwnedGame(product_id=1207658695, name="The Witcher 3")]

    async def fake_get_igdb_ids(self, source, uids):
        assert source == EXTERNAL_SOURCE_GOG
        return {}

    monkeypatch.setattr(GogClient, "get_owned_library", fake_get_owned_library)
    monkeypatch.setattr(IGDBClient, "get_igdb_ids_for_external", fake_get_igdb_ids)

    result = gog_jobs.run(lambda: db_session)

    assert result["failed"] == 0
    assert gog_repository.get_entry(db_session, 1207658695).game_id == game_id


def test_gog_import_leaves_an_entry_with_no_manual_candidate_unmatched(db_session, test_user, monkeypatch):
    _manual_game(db_session, "Some Other Game", "some-other-game")
    _configure_gog(test_user, db_session)

    async def fake_get_owned_library(self):
        return [GogOwnedGame(product_id=1207658695, name="The Witcher 3")]

    async def fake_get_igdb_ids(self, source, uids):
        return {}

    monkeypatch.setattr(GogClient, "get_owned_library", fake_get_owned_library)
    monkeypatch.setattr(IGDBClient, "get_igdb_ids_for_external", fake_get_igdb_ids)

    gog_jobs.run(lambda: db_session)

    assert gog_repository.get_entry(db_session, 1207658695).game_id is None


# ---------------------------------------------------------------------------
# Epic import.
# ---------------------------------------------------------------------------


@pytest.fixture(autouse=True)
def _no_epic_pacing(monkeypatch):
    monkeypatch.setattr(epic_jobs, "_PACE_DELAY_SECONDS", 0)


def _connect_epic(db_session, test_user, token="refresh-1"):
    test_user.epic_refresh_token = token
    db_session.commit()


def _epic_library(monkeypatch, games, rotated_token="refresh-2"):
    async def fake_get_owned_games(self):
        self._refresh_token = rotated_token
        return games

    monkeypatch.setattr(EpicClient, "get_owned_games", fake_get_owned_games)


def _epic_igdb(monkeypatch, mapping):
    async def fake_lookup(self, uids):
        return {uid: mapping[uid] for uid in uids if uid in mapping}

    async def fake_title_lookup(self, titles):
        return {}

    async def fake_game_table_lookup(self, titles):
        return {}

    monkeypatch.setattr(IGDBClient, "get_igdb_ids_for_epic_uids", fake_lookup)
    monkeypatch.setattr(IGDBClient, "get_igdb_ids_for_epic_names", fake_title_lookup)
    monkeypatch.setattr(IGDBClient, "get_igdb_ids_for_game_names", fake_game_table_lookup)


def _epic_owned(item_id: str, name: str) -> EpicOwnedGame:
    return EpicOwnedGame(
        catalog_item_id=item_id,
        namespace=f"ns-{item_id}",
        product_id=None,
        name=name,
        cover_url=f"https://cdn.epic.test/{item_id}.jpg",
    )


def test_epic_import_links_a_lone_manual_game(db_session, test_user, monkeypatch):
    game = _manual_game(db_session, "Hades", "hades")
    game_id = game.id  # captured before run() below closes db_session
    _connect_epic(db_session, test_user)
    _epic_library(monkeypatch, [_epic_owned("item-1", "Hades")])
    _epic_igdb(monkeypatch, {})

    result = epic_jobs.run(lambda: db_session)

    assert result["failed"] == 0
    assert epic_repository.get_entry(db_session, "item-1").game_id == game_id


def test_epic_import_prefers_the_igdb_match_over_a_manual_namesake(db_session, test_user, monkeypatch):
    igdb_game = _igdb_game(db_session, igdb_id=100, name="Hades")
    igdb_game_id = igdb_game.id  # captured before run() below closes db_session
    _manual_game(db_session, "Hades", "hades-manual")
    _connect_epic(db_session, test_user)
    _epic_library(monkeypatch, [_epic_owned("item-1", "Hades")])
    _epic_igdb(monkeypatch, {"item-1": 100})

    epic_jobs.run(lambda: db_session)

    assert epic_repository.get_entry(db_session, "item-1").game_id == igdb_game_id


def test_epic_import_leaves_an_entry_with_no_manual_candidate_unmatched(db_session, test_user, monkeypatch):
    _manual_game(db_session, "Some Other Game", "some-other-game")
    _connect_epic(db_session, test_user)
    _epic_library(monkeypatch, [_epic_owned("item-1", "Obscure Thing")])
    _epic_igdb(monkeypatch, {})

    epic_jobs.run(lambda: db_session)

    assert epic_repository.get_entry(db_session, "item-1").game_id is None


def test_epic_import_links_a_second_entry_to_the_same_manual_game(db_session, test_user, monkeypatch):
    # The PC and Android listings of one title are two entries with the same
    # name — the fallback links both to the one hand-added game.
    game = _manual_game(db_session, "Hades", "hades")
    game_id = game.id  # captured before run() below closes db_session
    db_session.add(
        EpicLibraryEntry(
            epic_catalog_item_id="item-0", epic_namespace="ns-item-0", epic_name="Hades", game_id=game_id
        )
    )
    db_session.commit()
    _connect_epic(db_session, test_user)
    _epic_library(monkeypatch, [_epic_owned("item-0", "Hades"), _epic_owned("item-1", "Hades")])
    _epic_igdb(monkeypatch, {})

    epic_jobs.run(lambda: db_session)

    entries = {entry.epic_catalog_item_id: entry.game_id for entry in db_session.query(EpicLibraryEntry).all()}
    assert entries == {"item-0": game_id, "item-1": game_id}
