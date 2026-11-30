"""Per-integration sync-platform picker: the three PUT routes and the landing
platform each store's sync uses. The routes take the frontend's actual payload
(camelCase platformId); the sync tests seed a platform + entry, sync, and assert
the new copy lands on the chosen platform — or on today's default when unset."""

from app.models.catalog import Game, GameCategory, Platform
from app.models.epic import EpicLibraryEntry
from app.models.gog import GogLibraryEntry
from app.models.library import GameProgress, LibraryItem, LibraryStatus, MediaFormat
from app.models.steam import SteamLibraryEntry, SteamWishlistEntry

STORES = ("steam", "gog", "epic")
STATUS_KEYS = {
    "steam": "steamSyncPlatformId",
    "gog": "gogSyncPlatformId",
    "epic": "epicSyncPlatformId",
}


def _seed_platform(db_session, name, slug):
    platform = Platform(name=name, slug=slug)
    db_session.add(platform)
    db_session.commit()
    return platform


def _seed_steam_entry(db_session, steam_app_id=220, playtime=754):
    game = Game(igdb_id=233, name="Half-Life 2", slug="half-life-2", category=GameCategory.MAIN_GAME)
    db_session.add(game)
    db_session.commit()
    db_session.add(
        SteamLibraryEntry(
            steam_app_id=steam_app_id,
            steam_name="Half-Life 2",
            steam_playtime_minutes=playtime,
            game_id=game.id,
        )
    )
    db_session.commit()
    return game


def _seed_epic_entry(db_session, catalog_item_id="item-1"):
    game = Game(igdb_id=103329, name="Control", slug="control", category=GameCategory.MAIN_GAME)
    db_session.add(game)
    db_session.commit()
    db_session.add(
        EpicLibraryEntry(
            epic_catalog_item_id=catalog_item_id,
            epic_namespace=f"ns-{catalog_item_id}",
            epic_name="Control",
            game_id=game.id,
        )
    )
    db_session.commit()
    return game


def _seed_gog_entry(db_session, gog_product_id=1207658695):
    game = Game(igdb_id=233, name="The Witcher 3", slug="the-witcher-3", category=GameCategory.MAIN_GAME)
    db_session.add(game)
    db_session.commit()
    db_session.add(
        GogLibraryEntry(
            gog_product_id=gog_product_id,
            gog_name="The Witcher 3",
            game_id=game.id,
        )
    )
    db_session.commit()
    return game


# --- routes ---------------------------------------------------------------------------


def test_sync_platform_routes_require_auth(client):
    for store in STORES:
        assert client.put(f"/api/integrations/{store}/sync-platform", json={"platformId": 1}).status_code == 401


def test_set_sync_platform_persists_per_store(auth_client, db_session):
    mac = _seed_platform(db_session, "Mac", "mac")
    linux = _seed_platform(db_session, "Linux", "linux")
    deck = _seed_platform(db_session, "Steam Deck", "steam-deck")

    for store, platform in (("steam", mac), ("gog", linux), ("epic", deck)):
        response = auth_client.put(
            f"/api/integrations/{store}/sync-platform", json={"platformId": platform.id}
        )
        assert response.status_code == 200
        assert response.json()[STATUS_KEYS[store]] == platform.id

    status = auth_client.get("/api/integrations").json()
    assert status["steamSyncPlatformId"] == mac.id
    assert status["gogSyncPlatformId"] == linux.id
    assert status["epicSyncPlatformId"] == deck.id


def test_sync_platform_status_starts_unset(auth_client):
    status = auth_client.get("/api/integrations").json()
    assert status["steamSyncPlatformId"] is None
    assert status["gogSyncPlatformId"] is None
    assert status["epicSyncPlatformId"] is None


def test_clear_sync_platform_with_null(auth_client, db_session):
    mac = _seed_platform(db_session, "Mac", "mac")
    auth_client.put("/api/integrations/steam/sync-platform", json={"platformId": mac.id})

    response = auth_client.put("/api/integrations/steam/sync-platform", json={"platformId": None})

    assert response.status_code == 200
    assert response.json()["steamSyncPlatformId"] is None
    assert auth_client.get("/api/integrations").json()["steamSyncPlatformId"] is None


def test_set_sync_platform_rejects_unknown_id(auth_client):
    for store in STORES:
        response = auth_client.put(f"/api/integrations/{store}/sync-platform", json={"platformId": 99999})
        assert response.status_code == 400
        assert "Platform 99999 not found" in response.json()["detail"]
        # The failed set must not have stuck.
        assert auth_client.get("/api/integrations").json()[STATUS_KEYS[store]] is None


def test_set_sync_platform_for_one_store_leaves_the_others_alone(auth_client, db_session):
    mac = _seed_platform(db_session, "Mac", "mac")

    auth_client.put("/api/integrations/gog/sync-platform", json={"platformId": mac.id})

    status = auth_client.get("/api/integrations").json()
    assert status["steamSyncPlatformId"] is None
    assert status["gogSyncPlatformId"] == mac.id
    assert status["epicSyncPlatformId"] is None


# --- sync landing platform ------------------------------------------------------------


def test_steam_sync_lands_a_new_copy_on_the_chosen_platform(auth_client, db_session):
    mac = _seed_platform(db_session, "Mac", "mac")
    game = _seed_steam_entry(db_session)
    auth_client.put("/api/integrations/steam/sync-platform", json={"platformId": mac.id})

    response = auth_client.post("/api/integrations/steam/sync", json={"steamAppIds": [220]})

    assert response.status_code == 200
    [item] = db_session.query(LibraryItem).filter(LibraryItem.game_id == game.id).all()
    assert item.platform_id == mac.id
    assert item.digital_storefront == "Steam"
    progress = db_session.query(GameProgress).filter(GameProgress.game_id == game.id).one()
    assert progress.platform_id == mac.id
    assert progress.playtime_minutes == 754


def test_steam_sync_lands_on_the_steam_platform_when_unset(auth_client, db_session):
    game = _seed_steam_entry(db_session)

    auth_client.post("/api/integrations/steam/sync", json={"steamAppIds": [220]})

    [item] = db_session.query(LibraryItem).filter(LibraryItem.game_id == game.id).all()
    assert item.platform.name == "Steam"


def test_steam_sync_uses_the_chosen_platform_for_progress_when_the_item_has_none(
    auth_client, db_session
):
    # An existing Steam copy with no platform set (platform_id is optional) keeps
    # its row — only the platform its progress lands on comes from the picker.
    mac = _seed_platform(db_session, "Mac", "mac")
    game = _seed_steam_entry(db_session)
    db_session.add(
        LibraryItem(
            game_id=game.id,
            platform_id=None,
            status=LibraryStatus.OWNED,
            format=MediaFormat.DIGITAL,
            digital_storefront="Steam",
        )
    )
    db_session.commit()
    auth_client.put("/api/integrations/steam/sync-platform", json={"platformId": mac.id})

    auth_client.post("/api/integrations/steam/sync", json={"steamAppIds": [220]})

    assert db_session.query(LibraryItem).filter(LibraryItem.game_id == game.id).count() == 1
    progress = db_session.query(GameProgress).filter(GameProgress.game_id == game.id).one()
    assert progress.platform_id == mac.id
    assert progress.playtime_minutes == 754


def test_steam_sync_with_a_stale_stored_platform_falls_back_to_the_default(auth_client, db_session):
    # A stored id that no longer resolves (platform deleted after the pick) must
    # not break the sync — it lands on today's default instead.
    game = _seed_steam_entry(db_session)
    mac = _seed_platform(db_session, "Mac", "mac")
    auth_client.put("/api/integrations/steam/sync-platform", json={"platformId": mac.id})
    db_session.delete(mac)
    db_session.commit()

    response = auth_client.post("/api/integrations/steam/sync", json={"steamAppIds": [220]})

    assert response.status_code == 200
    assert response.json() == {"synced": 1, "failed": 0, "failures": []}
    [item] = db_session.query(LibraryItem).filter(LibraryItem.game_id == game.id).all()
    assert item.platform.name == "Steam"


def test_steam_wishlist_sync_lands_on_the_chosen_platform(auth_client, db_session):
    mac = _seed_platform(db_session, "Mac", "mac")
    game = Game(igdb_id=233, name="Half-Life 2", slug="half-life-2", category=GameCategory.MAIN_GAME)
    db_session.add(game)
    db_session.commit()
    db_session.add(
        SteamWishlistEntry(
            steam_app_id=220, steam_name="Half-Life 2", game_id=game.id, wishlist_added_at=None
        )
    )
    db_session.commit()
    auth_client.put("/api/integrations/steam/sync-platform", json={"platformId": mac.id})

    response = auth_client.post("/api/integrations/steam/wishlist/sync", json={"steamAppIds": [220]})

    assert response.status_code == 200
    [item] = db_session.query(LibraryItem).filter(LibraryItem.game_id == game.id).all()
    assert item.platform_id == mac.id
    assert item.status == LibraryStatus.WISHLIST
    assert item.digital_storefront == "Steam"


def test_epic_sync_lands_a_new_copy_on_the_chosen_platform(auth_client, db_session):
    mac = _seed_platform(db_session, "Mac", "mac")
    game = _seed_epic_entry(db_session)
    auth_client.put("/api/integrations/epic/sync-platform", json={"platformId": mac.id})

    response = auth_client.post("/api/integrations/epic/sync", json={"epicCatalogItemIds": ["item-1"]})

    assert response.status_code == 200
    [item] = db_session.query(LibraryItem).filter(LibraryItem.game_id == game.id).all()
    assert item.platform_id == mac.id
    assert item.digital_storefront == "Epic Games Store"


def test_epic_sync_lands_on_pc_when_unset(auth_client, db_session):
    game = _seed_epic_entry(db_session)

    auth_client.post("/api/integrations/epic/sync", json={"epicCatalogItemIds": ["item-1"]})

    [item] = db_session.query(LibraryItem).filter(LibraryItem.game_id == game.id).all()
    assert item.platform.slug == "win"
    assert item.platform.name == "PC (Microsoft Windows)"


def test_epic_sync_with_a_stale_stored_platform_falls_back_to_pc(auth_client, db_session):
    game = _seed_epic_entry(db_session)
    mac = _seed_platform(db_session, "Mac", "mac")
    auth_client.put("/api/integrations/epic/sync-platform", json={"platformId": mac.id})
    db_session.delete(mac)
    db_session.commit()

    auth_client.post("/api/integrations/epic/sync", json={"epicCatalogItemIds": ["item-1"]})

    [item] = db_session.query(LibraryItem).filter(LibraryItem.game_id == game.id).all()
    assert item.platform.slug == "win"


def test_gog_sync_lands_a_new_copy_on_the_chosen_platform(auth_client, db_session):
    mac = _seed_platform(db_session, "Mac", "mac")
    game = _seed_gog_entry(db_session)
    auth_client.put("/api/integrations/gog/sync-platform", json={"platformId": mac.id})

    response = auth_client.post("/api/integrations/gog/sync", json={"gogProductIds": [1207658695]})

    assert response.status_code == 200
    [item] = db_session.query(LibraryItem).filter(LibraryItem.game_id == game.id).all()
    assert item.platform_id == mac.id
    assert item.digital_storefront == "GOG"


def test_gog_sync_lands_on_gog_galaxy_when_unset(auth_client, db_session):
    game = _seed_gog_entry(db_session)

    auth_client.post("/api/integrations/gog/sync", json={"gogProductIds": [1207658695]})

    [item] = db_session.query(LibraryItem).filter(LibraryItem.game_id == game.id).all()
    assert item.platform.slug == "gog-galaxy"


def test_gog_sync_with_a_stale_stored_platform_falls_back_to_gog_galaxy(auth_client, db_session):
    game = _seed_gog_entry(db_session)
    mac = _seed_platform(db_session, "Mac", "mac")
    auth_client.put("/api/integrations/gog/sync-platform", json={"platformId": mac.id})
    db_session.delete(mac)
    db_session.commit()

    auth_client.post("/api/integrations/gog/sync", json={"gogProductIds": [1207658695]})

    [item] = db_session.query(LibraryItem).filter(LibraryItem.game_id == game.id).all()
    assert item.platform.slug == "gog-galaxy"
