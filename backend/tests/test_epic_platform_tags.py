"""Epic platform tags: releaseInfo tags -> landing platform.

A title Epic's catalog tags as mobile-only or Mac-only lands on that platform
instead of PC; a title the tags can't decide stays on the picked/default Epic
sync platform. The catalog's releaseInfo shape can't be probed from the
sandbox (the public fetch needs a sign-in), so every level is defensive and
the tests drive the tags through fake catalog items.
"""

import pytest

from app.models.catalog import Game, GameCategory, Platform
from app.models.epic import EpicLibraryEntry
from app.models.library import LibraryItem, LibraryStatus, MediaFormat
from app.repositories import platform_repository
from app.services import epic_jobs, epic_service
from app.services.epic_client import EpicClient, EpicOwnedGame
from app.services.igdb_client import IGDBClient


def _owned(item_id: str, name: str, platform_tags: list[str] | None = None) -> EpicOwnedGame:
    return EpicOwnedGame(
        catalog_item_id=item_id,
        namespace=f"ns-{item_id}",
        product_id=None,
        name=name,
        cover_url=f"https://cdn.epic.test/{item_id}.jpg",
        platform_tags=list(platform_tags or []),
    )


def _game(db_session, name: str, igdb_id: int) -> Game:
    game = Game(igdb_id=igdb_id, name=name, slug=name.lower().replace(" ", "-"), category=GameCategory.MAIN_GAME)
    db_session.add(game)
    db_session.commit()
    return game


def _entry(db_session, catalog_item_id: str, game: Game | None, platform: Platform | None = None) -> EpicLibraryEntry:
    entry = EpicLibraryEntry(
        epic_catalog_item_id=catalog_item_id,
        epic_namespace=f"ns-{catalog_item_id}",
        epic_name=catalog_item_id,
        game_id=game.id if game else None,
        platform_id=platform.id if platform else None,
    )
    db_session.add(entry)
    db_session.commit()
    return entry


def _fake_library(monkeypatch, games):
    async def fake_get_owned_games(self):
        self._refresh_token = "refresh-2"
        return games

    monkeypatch.setattr(EpicClient, "get_owned_games", fake_get_owned_games)


def _fake_igdb(monkeypatch, mapping):
    async def fake_lookup(self, uids):
        return {uid: mapping[uid] for uid in uids if uid in mapping}

    async def fake_title_lookup(self, titles):
        return {}

    monkeypatch.setattr(IGDBClient, "get_igdb_ids_for_epic_uids", fake_lookup)
    monkeypatch.setattr(IGDBClient, "get_igdb_ids_for_epic_names", fake_title_lookup)


@pytest.fixture(autouse=True)
def _no_pacing(monkeypatch):
    monkeypatch.setattr(epic_jobs, "_PACE_DELAY_SECONDS", 0)


# --- tag -> platform resolution -----------------------------------------------------


@pytest.mark.parametrize(
    ("tags", "expected"),
    [
        (["Windows"], None),
        (["windows"], None),  # case-insensitive
        (["Windows", "Android"], None),  # PC + mobile is a PC game
        (["Windows", "Mac"], None),
        ([], None),
        (["Linux"], None),  # unrecognized tags don't decide
        (["Android"], ("Android", "android", "Android", 34)),
        (["Android", "iOS"], ("Android", "android", "Android", 34)),  # Android first
        (["iOS"], ("iOS", "ios", "iOS", 39)),
        (["iOS", "Mac"], ("iOS", "ios", "iOS", 39)),  # iOS before Mac
        (["Mac"], ("Mac", "mac", "Mac", 14)),
        (["macOS"], ("Mac", "mac", "Mac", 14)),  # the store's other Mac spelling
    ],
)
def test_tag_resolution(db_session, tags, expected):
    platform = epic_service.resolve_tag_platform(db_session, tags)

    if expected is None:
        assert platform is None
    else:
        name, slug, abbreviation, igdb_id = expected
        assert (platform.name, platform.slug, platform.abbreviation, platform.igdb_id) == (
            name,
            slug,
            abbreviation,
            igdb_id,
        )


def test_resolution_reuses_the_platform_igdb_already_created(db_session):
    igdb_row = platform_repository.get_or_create_by_igdb(
        db_session, igdb_id=34, name="Android", slug="android", abbreviation="Android"
    )

    assert epic_service.resolve_tag_platform(db_session, ["Android"]).id == igdb_row.id
    assert db_session.query(Platform).filter(Platform.igdb_id == 34).count() == 1


def test_resolution_backfills_the_igdb_link_onto_a_slug_only_row(db_session):
    slug_only = Platform(name="Android", slug="android", abbreviation="Android")
    db_session.add(slug_only)
    db_session.commit()

    platform = epic_service.resolve_tag_platform(db_session, ["Android"])

    assert platform.id == slug_only.id
    assert platform.igdb_id == 34
    assert db_session.query(Platform).filter(Platform.slug == "android").count() == 1


# --- landing platform in _sync_one --------------------------------------------------


def _synced_platform(db_session) -> Platform:
    [item] = db_session.query(LibraryItem).all()
    return db_session.get(Platform, item.platform_id)


@pytest.mark.parametrize(
    ("tags", "expected_slug"),
    [
        (["Android"], "android"),
        (["iOS"], "ios"),
        (["Mac"], "mac"),
        (["Windows"], "win"),
        (["Windows", "Android"], "win"),
        ([], "win"),
        (["Linux"], "win"),
    ],
)
def test_sync_lands_on_the_tag_decided_platform(db_session, test_user, tags, expected_slug):
    game = _game(db_session, "Tagged", igdb_id=1)
    platform = epic_service.resolve_tag_platform(db_session, tags)
    _entry(db_session, "item-1", game, platform)

    epic_service.sync_entries(db_session, ["item-1"])

    item = db_session.query(LibraryItem).one()
    assert item.status == LibraryStatus.OWNED
    assert item.format == MediaFormat.DIGITAL
    assert item.digital_storefront == "Epic Games Store"
    assert _synced_platform(db_session).slug == expected_slug


def test_the_per_store_pick_still_governs_titles_the_tags_dont_move(db_session, test_user):
    game = _game(db_session, "Picked", igdb_id=1)
    mac = epic_service.resolve_tag_platform(db_session, ["Mac"])
    test_user.epic_sync_platform_id = mac.id
    db_session.commit()
    _entry(db_session, "item-1", game)

    epic_service.sync_entries(db_session, ["item-1"])

    assert _synced_platform(db_session).slug == "mac"


def test_the_tag_decision_beats_the_per_store_pick(db_session, test_user):
    game = _game(db_session, "Tagged", igdb_id=1)
    mac = epic_service.resolve_tag_platform(db_session, ["Mac"])
    android = epic_service.resolve_tag_platform(db_session, ["Android"])
    test_user.epic_sync_platform_id = mac.id
    db_session.commit()
    _entry(db_session, "item-1", game, android)

    epic_service.sync_entries(db_session, ["item-1"])

    assert _synced_platform(db_session).slug == "android"


def test_an_already_synced_copy_is_never_repointed(db_session, test_user):
    game = _game(db_session, "Synced", igdb_id=1)
    pc = platform_repository.get_or_create_by_igdb(
        db_session, igdb_id=6, name="PC (Microsoft Windows)", slug="win", abbreviation="PC"
    )
    android = epic_service.resolve_tag_platform(db_session, ["Android"])
    db_session.add(
        LibraryItem(
            game_id=game.id,
            platform_id=pc.id,
            status=LibraryStatus.OWNED,
            format=MediaFormat.DIGITAL,
            digital_storefront="Epic Games Store",
        )
    )
    db_session.commit()
    _entry(db_session, "item-1", game, android)

    epic_service.sync_entries(db_session, ["item-1"])

    assert db_session.query(LibraryItem).count() == 1
    assert _synced_platform(db_session).slug == "win"


def test_a_deleted_stored_platform_falls_back_to_the_pick(db_session, test_user):
    game = _game(db_session, "Orphaned", igdb_id=1)
    android = epic_service.resolve_tag_platform(db_session, ["Android"])
    entry = _entry(db_session, "item-1", game, android)
    db_session.delete(android)
    db_session.commit()
    db_session.refresh(entry)

    assert epic_service.effective_platform(db_session, entry).slug == "win"


# --- the import job carries the platform --------------------------------------------


def _connect(db_session, test_user):
    test_user.epic_refresh_token = "refresh-1"
    db_session.commit()


def test_import_stores_the_tag_decided_platform_on_unmatched_entries_too(db_session, test_user, monkeypatch):
    _connect(db_session, test_user)
    _fake_library(
        monkeypatch,
        [
            _owned("android-game", "Android Game", ["Android"]),
            _owned("win-game", "Windows Game", ["Windows"]),
            _owned("no-tags", "No Tags"),
        ],
    )
    _fake_igdb(monkeypatch, {})

    epic_jobs.run(lambda: db_session)

    entries = {e.epic_catalog_item_id: e for e in db_session.query(EpicLibraryEntry).all()}
    assert entries["android-game"].platform.slug == "android"
    assert entries["android-game"].platform.igdb_id == 34
    assert entries["win-game"].platform_id is None
    assert entries["no-tags"].platform_id is None


def test_reimport_re_resolves_and_a_tagless_run_keeps_the_decision(db_session, test_user, monkeypatch):
    _connect(db_session, test_user)
    _fake_igdb(monkeypatch, {})

    _fake_library(monkeypatch, [_owned("game", "Game", ["Android"])])
    epic_jobs.run(lambda: db_session)
    assert db_session.query(EpicLibraryEntry).one().platform.slug == "android"

    # A run with no usable tags (flaky catalog response) must not erase the decision.
    _fake_library(monkeypatch, [_owned("game", "Game")])
    epic_jobs.run(lambda: db_session)
    assert db_session.query(EpicLibraryEntry).one().platform.slug == "android"

    # ...but tags that now say Windows send it back to the picked/default platform.
    _fake_library(monkeypatch, [_owned("game", "Game", ["Windows", "Android"])])
    epic_jobs.run(lambda: db_session)
    assert db_session.query(EpicLibraryEntry).one().platform_id is None


# --- the entries response -----------------------------------------------------------


def test_entries_report_the_effective_landing_platform(auth_client, db_session):
    game = _game(db_session, "Tagged", igdb_id=1)
    android = epic_service.resolve_tag_platform(db_session, ["Android"])
    _entry(db_session, "a", game, android)
    _entry(db_session, "b", _game(db_session, "Untagged", igdb_id=2))

    rows = {row["epicCatalogItemId"]: row for row in auth_client.get("/api/integrations/epic/entries").json()}

    assert rows["a"]["platformName"] == "Android"
    assert rows["b"]["platformName"] == "PC (Microsoft Windows)"
