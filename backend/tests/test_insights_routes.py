from app.models.catalog import Game, GameCategory, Platform
from app.models.hardware import AccessoryDeviceLink, HardwareReferenceEntry, UserAccessory, UserDevice
from app.models.itad import ItadPriceCache
from app.models.library import CaseType, GameProgress, LibraryItem, LibraryStatus, MediaFormat, PlayStatus
from app.models.nintendo import NintendoPriceCache
from app.models.platprices import PlatPricesCache


def test_duplicate_library_items_requires_auth(client):
    response = client.get("/api/insights/duplicate-library-items")

    assert response.status_code == 401


def test_no_duplicates_when_library_items_differ(auth_client, db_session, seed_game, seed_platform):
    db_session.add(LibraryItem(game_id=seed_game.id, platform_id=seed_platform.id, status=LibraryStatus.OWNED))
    db_session.add(LibraryItem(game_id=seed_game.id, platform_id=None, status=LibraryStatus.OWNED))
    db_session.commit()

    response = auth_client.get("/api/insights/duplicate-library-items")

    assert response.status_code == 200
    assert response.json() == []


def test_detects_duplicate_library_items(auth_client, db_session, seed_game, seed_platform, seed_region):
    db_session.add(
        LibraryItem(
            game_id=seed_game.id, platform_id=seed_platform.id, region_id=seed_region.id, status=LibraryStatus.OWNED
        )
    )
    db_session.add(
        LibraryItem(
            game_id=seed_game.id, platform_id=seed_platform.id, region_id=seed_region.id, status=LibraryStatus.OWNED
        )
    )
    db_session.commit()

    response = auth_client.get("/api/insights/duplicate-library-items")

    assert response.status_code == 200
    [group] = response.json()
    assert group["gameId"] == seed_game.id
    assert group["gameName"] == seed_game.name
    assert len(group["items"]) == 2


def test_duplicate_detection_treats_null_platform_as_equal(auth_client, db_session, seed_game):
    db_session.add(LibraryItem(game_id=seed_game.id, status=LibraryStatus.WISHLIST))
    db_session.add(LibraryItem(game_id=seed_game.id, status=LibraryStatus.WISHLIST))
    db_session.commit()

    response = auth_client.get("/api/insights/duplicate-library-items")

    [group] = response.json()
    assert len(group["items"]) == 2


def _seed_duplicate_group(db_session, seed_game, seed_platform, seed_region):
    db_session.add(
        LibraryItem(
            game_id=seed_game.id, platform_id=seed_platform.id, region_id=seed_region.id, status=LibraryStatus.OWNED
        )
    )
    db_session.add(
        LibraryItem(
            game_id=seed_game.id, platform_id=seed_platform.id, region_id=seed_region.id, status=LibraryStatus.OWNED
        )
    )
    db_session.commit()


def test_ignoring_a_duplicate_group_hides_it_and_lists_it_as_ignored(
    auth_client, db_session, seed_game, seed_platform, seed_region
):
    _seed_duplicate_group(db_session, seed_game, seed_platform, seed_region)

    response = auth_client.post(
        "/api/insights/duplicate-library-items/ignore",
        json={
            "game_id": seed_game.id,
            "status": "owned",
            "platform_id": seed_platform.id,
            "region_id": seed_region.id,
            "format": None,
            "edition": None,
        },
    )

    assert response.status_code == 200
    ignored = response.json()
    assert ignored["gameId"] == seed_game.id
    assert ignored["gameName"] == seed_game.name
    assert ignored["platformName"] == seed_platform.name

    assert auth_client.get("/api/insights/duplicate-library-items").json() == []
    [listed] = auth_client.get("/api/insights/duplicate-library-items/ignored").json()
    assert listed["id"] == ignored["id"]


def test_ignoring_a_duplicate_group_twice_is_idempotent(
    auth_client, db_session, seed_game, seed_platform, seed_region
):
    _seed_duplicate_group(db_session, seed_game, seed_platform, seed_region)
    payload = {
        "game_id": seed_game.id,
        "status": "owned",
        "platform_id": seed_platform.id,
        "region_id": seed_region.id,
        "format": None,
        "edition": None,
    }

    first = auth_client.post("/api/insights/duplicate-library-items/ignore", json=payload).json()
    second = auth_client.post("/api/insights/duplicate-library-items/ignore", json=payload).json()

    assert first["id"] == second["id"]
    assert len(auth_client.get("/api/insights/duplicate-library-items/ignored").json()) == 1


def test_unignoring_a_duplicate_group_brings_it_back(
    auth_client, db_session, seed_game, seed_platform, seed_region
):
    _seed_duplicate_group(db_session, seed_game, seed_platform, seed_region)
    ignored_id = auth_client.post(
        "/api/insights/duplicate-library-items/ignore",
        json={
            "game_id": seed_game.id,
            "status": "owned",
            "platform_id": seed_platform.id,
            "region_id": seed_region.id,
            "format": None,
            "edition": None,
        },
    ).json()["id"]

    assert auth_client.post(f"/api/insights/duplicate-library-items/ignored/{ignored_id}/unignore").status_code == 204
    assert len(auth_client.get("/api/insights/duplicate-library-items").json()) == 1
    assert auth_client.get("/api/insights/duplicate-library-items/ignored").json() == []


def test_unignoring_an_unknown_group_is_404(auth_client):
    response = auth_client.post("/api/insights/duplicate-library-items/ignored/999999/unignore")

    assert response.status_code == 404


def test_duplicate_ignore_endpoints_require_auth(client):
    assert client.post("/api/insights/duplicate-library-items/ignore", json={}).status_code == 401
    assert client.get("/api/insights/duplicate-library-items/ignored").status_code == 401
    assert client.post("/api/insights/duplicate-library-items/ignored/1/unignore").status_code == 401


def test_missing_addons_requires_auth(client):
    response = client.get("/api/insights/missing-addons")

    assert response.status_code == 401


def test_missing_addons_empty_when_nothing_owned(auth_client, seed_game):
    response = auth_client.get("/api/insights/missing-addons")

    assert response.status_code == 200
    assert response.json() == []


def test_missing_addons_flags_unowned_addon_of_owned_game(auth_client, db_session, seed_game, seed_platform):
    addon = Game(igdb_id=9001, name="Test Game DLC", category=GameCategory.DLC_ADDON, parent_game_id=seed_game.id)
    db_session.add(addon)
    db_session.add(LibraryItem(game_id=seed_game.id, platform_id=seed_platform.id, status=LibraryStatus.OWNED))
    db_session.commit()

    response = auth_client.get("/api/insights/missing-addons")

    assert response.status_code == 200
    [entry] = response.json()
    assert entry["game"]["id"] == seed_game.id
    assert [a["id"] for a in entry["missingAddons"]] == [addon.id]


def test_missing_addons_excludes_addon_the_user_already_owns(auth_client, db_session, seed_game, seed_platform):
    addon = Game(igdb_id=9002, name="Owned DLC", category=GameCategory.DLC_ADDON, parent_game_id=seed_game.id)
    db_session.add(addon)
    db_session.add(LibraryItem(game_id=seed_game.id, platform_id=seed_platform.id, status=LibraryStatus.OWNED))
    db_session.commit()
    db_session.add(LibraryItem(game_id=addon.id, status=LibraryStatus.OWNED))
    db_session.commit()

    response = auth_client.get("/api/insights/missing-addons")

    assert response.json() == []


def test_missing_addons_ignores_unowned_base_game(auth_client, db_session, seed_game):
    addon = Game(igdb_id=9003, name="DLC of unowned game", category=GameCategory.DLC_ADDON, parent_game_id=seed_game.id)
    db_session.add(addon)
    db_session.commit()

    response = auth_client.get("/api/insights/missing-addons")

    assert response.json() == []


def test_missing_addons_exposes_ownership_and_auto_discovered_on_every_ref(
    auth_client, db_session, seed_game, seed_platform
):
    """Regression test for a real reported bug: GameCard greyscaled every addon on the
    Missing Addons page regardless of actual ownership, because InsightGameRefResponse
    carried no owned/wishlisted/autoDiscovered at all — GameCard read them as undefined and
    treated every card as neither owned nor wishlisted."""
    wishlisted_addon = Game(
        igdb_id=9010, name="Wishlisted Addon", category=GameCategory.DLC_ADDON, parent_game_id=seed_game.id
    )
    plain_addon = Game(
        igdb_id=9011, name="Plain Missing Addon", category=GameCategory.DLC_ADDON, parent_game_id=seed_game.id
    )
    db_session.add_all([wishlisted_addon, plain_addon])
    db_session.add(LibraryItem(game_id=seed_game.id, platform_id=seed_platform.id, status=LibraryStatus.OWNED))
    db_session.add(LibraryItem(game_id=wishlisted_addon.id, status=LibraryStatus.WISHLIST))
    db_session.commit()

    response = auth_client.get("/api/insights/missing-addons")

    [entry] = response.json()
    assert entry["game"]["owned"] is True
    assert entry["game"]["autoDiscovered"] is False
    addons_by_name = {a["name"]: a for a in entry["missingAddons"]}
    assert addons_by_name["Wishlisted Addon"]["owned"] is False
    assert addons_by_name["Wishlisted Addon"]["wishlisted"] is True
    assert addons_by_name["Plain Missing Addon"]["owned"] is False
    assert addons_by_name["Plain Missing Addon"]["wishlisted"] is False


def test_missing_addons_supports_search_and_sort(auth_client, db_session, seed_game, seed_platform):
    other_game = Game(igdb_id=9012, name="Another Owned Game", category=GameCategory.MAIN_GAME)
    db_session.add(other_game)
    db_session.flush()  # other_game.id must exist before it's used as an addon's parent below
    other_addon = Game(
        igdb_id=9013, name="Other DLC", category=GameCategory.DLC_ADDON, parent_game_id=other_game.id
    )
    seed_addon = Game(
        igdb_id=9014, name="Seed DLC", category=GameCategory.DLC_ADDON, parent_game_id=seed_game.id
    )
    db_session.add_all([other_addon, seed_addon])
    db_session.add(LibraryItem(game_id=seed_game.id, platform_id=seed_platform.id, status=LibraryStatus.OWNED))
    db_session.add(LibraryItem(game_id=other_game.id, platform_id=seed_platform.id, status=LibraryStatus.OWNED))
    db_session.commit()

    search_response = auth_client.get("/api/insights/missing-addons", params={"search": "Another"})
    assert [e["game"]["name"] for e in search_response.json()] == ["Another Owned Game"]

    sorted_response = auth_client.get("/api/insights/missing-addons", params={"sort": "name_desc"})
    assert [e["game"]["name"] for e in sorted_response.json()] == ["Test Game", "Another Owned Game"]


def test_missing_addons_filters_by_platform(auth_client, db_session, seed_game, seed_platform, seed_pc_platform):
    other_game = Game(igdb_id=9015, name="PC Owned Game", category=GameCategory.MAIN_GAME)
    db_session.add(other_game)
    db_session.flush()  # other_game.id must exist before it's used as an addon's parent below
    other_addon = Game(
        igdb_id=9016, name="PC DLC", category=GameCategory.DLC_ADDON, parent_game_id=other_game.id
    )
    seed_addon = Game(
        igdb_id=9017, name="Console DLC", category=GameCategory.DLC_ADDON, parent_game_id=seed_game.id
    )
    db_session.add_all([other_addon, seed_addon])
    db_session.add(LibraryItem(game_id=seed_game.id, platform_id=seed_platform.id, status=LibraryStatus.OWNED))
    db_session.add(LibraryItem(game_id=other_game.id, platform_id=seed_pc_platform.id, status=LibraryStatus.OWNED))
    db_session.commit()

    response = auth_client.get("/api/insights/missing-addons", params={"platformId": seed_pc_platform.id})

    assert [e["game"]["name"] for e in response.json()] == ["PC Owned Game"]


def test_missing_addons_filters_by_steelbook_only(auth_client, db_session, seed_game, seed_platform):
    """Regression test: GameFilterParams (shared with GET /api/games and the Collection/
    Series addons endpoints) always carries steelbookOnly, default False — this endpoint must
    accept it too, or every call here 500s regardless of whether the caller ever sets it."""
    other_game = Game(igdb_id=9018, name="Non-Steelbook Owned Game", category=GameCategory.MAIN_GAME)
    db_session.add(other_game)
    db_session.flush()
    other_addon = Game(
        igdb_id=9019, name="Non-Steelbook DLC", category=GameCategory.DLC_ADDON, parent_game_id=other_game.id
    )
    seed_addon = Game(
        igdb_id=9020, name="Steelbook DLC", category=GameCategory.DLC_ADDON, parent_game_id=seed_game.id
    )
    db_session.add_all([other_addon, seed_addon])
    db_session.add(
        LibraryItem(
            game_id=seed_game.id,
            platform_id=seed_platform.id,
            status=LibraryStatus.OWNED,
            format=MediaFormat.PHYSICAL,
            case_type=CaseType.STEELBOOK,
        )
    )
    db_session.add(
        LibraryItem(
            game_id=other_game.id,
            platform_id=seed_platform.id,
            status=LibraryStatus.OWNED,
            format=MediaFormat.PHYSICAL,
            case_type=CaseType.STANDARD,
        )
    )
    db_session.commit()

    response = auth_client.get("/api/insights/missing-addons", params={"steelbookOnly": True})
    assert [e["game"]["name"] for e in response.json()] == ["Test Game"]

    response = auth_client.get("/api/insights/missing-addons")
    assert {e["game"]["name"] for e in response.json()} == {"Test Game", "Non-Steelbook Owned Game"}



def test_missing_addons_filters_by_the_owned_parents_play_status(auth_client, db_session, seed_game, seed_platform):
    other_game = Game(igdb_id=9030, name="Unstarted Owned Game", category=GameCategory.MAIN_GAME)
    db_session.add(other_game)
    db_session.flush()
    db_session.add_all(
        [
            Game(igdb_id=9031, name="Unstarted DLC", category=GameCategory.DLC_ADDON, parent_game_id=other_game.id),
            Game(igdb_id=9032, name="Playing DLC", category=GameCategory.DLC_ADDON, parent_game_id=seed_game.id),
            LibraryItem(game_id=seed_game.id, platform_id=seed_platform.id, status=LibraryStatus.OWNED),
            LibraryItem(game_id=other_game.id, platform_id=seed_platform.id, status=LibraryStatus.OWNED),
            GameProgress(game_id=seed_game.id, platform_id=seed_platform.id, play_status=PlayStatus.PLAYING),
        ]
    )
    db_session.commit()

    response = auth_client.get("/api/insights/missing-addons", params={"playStatus": "playing"})
    assert [e["game"]["name"] for e in response.json()] == ["Test Game"]

    response = auth_client.get("/api/insights/missing-addons", params={"playStatus": "none"})
    assert [e["game"]["name"] for e in response.json()] == ["Unstarted Owned Game"]

def test_missing_addons_excludes_non_dlc_like_categories(auth_client, db_session, seed_game, seed_platform):
    bundle = Game(igdb_id=9004, name="GOTY Edition", category=GameCategory.BUNDLE, parent_game_id=seed_game.id)
    standalone = Game(
        igdb_id=9005, name="Standalone Spinoff", category=GameCategory.STANDALONE_EXPANSION, parent_game_id=seed_game.id
    )
    uncategorized = Game(igdb_id=9006, name="Mystery Update", category=None, parent_game_id=seed_game.id)
    db_session.add_all([bundle, standalone, uncategorized])
    db_session.add(LibraryItem(game_id=seed_game.id, platform_id=seed_platform.id, status=LibraryStatus.OWNED))
    db_session.commit()

    response = auth_client.get("/api/insights/missing-addons")

    assert response.json() == []


def test_accessories_without_owned_hardware_requires_auth(client):
    response = client.get("/api/insights/accessories-without-owned-hardware")

    assert response.status_code == 401


def test_accessories_without_owned_hardware_empty_when_nothing_owned(auth_client):
    response = auth_client.get("/api/insights/accessories-without-owned-hardware")

    assert response.status_code == 200
    assert response.json() == []


def test_accessories_without_owned_hardware_flags_accessory_with_no_links(auth_client, db_session, seed_accessory):
    db_session.add(UserAccessory(accessory_id=seed_accessory.id, status=LibraryStatus.OWNED))
    db_session.commit()

    response = auth_client.get("/api/insights/accessories-without-owned-hardware")

    assert response.status_code == 200
    [item] = response.json()
    assert item["id"] == seed_accessory.id
    assert item["isCustom"] is True
    assert item["imageUrl"] is None
    assert item["wishlisted"] is False
    assert item["ownedQuantity"] == 1


def test_accessories_without_owned_hardware_carries_wishlist_and_owned_quantity(
    auth_client, db_session, seed_accessory
):
    # Two owned copies plus a wishlist row: the card shows ×2 and the heart, as on Hardware.
    db_session.add_all(
        [
            UserAccessory(accessory_id=seed_accessory.id, status=LibraryStatus.OWNED),
            UserAccessory(accessory_id=seed_accessory.id, status=LibraryStatus.OWNED),
            UserAccessory(accessory_id=seed_accessory.id, status=LibraryStatus.WISHLIST),
        ]
    )
    db_session.commit()

    response = auth_client.get("/api/insights/accessories-without-owned-hardware")

    [item] = response.json()
    assert item["ownedQuantity"] == 2
    assert item["wishlisted"] is True


def test_accessories_without_owned_hardware_falls_back_to_the_curated_image(auth_client, db_session, seed_accessory):
    # A catalog accessory has no upload of its own; like the Hardware page, its reference
    # entry's curated product shot stands in (a real file in backend/static/hardware-reference).
    entry = HardwareReferenceEntry(
        brand="Nintendo",
        family="Nintendo 64",
        generation="Nintendo 64",
        artefact="Nintendo 64",
        official_name="Nintendo 64",
        category="Console",
        type="Device",
        release_date="1996",
        discontinued=False,
    )
    db_session.add(entry)
    db_session.flush()
    seed_accessory.hardware_reference_entry_id = entry.id
    db_session.add(UserAccessory(accessory_id=seed_accessory.id, status=LibraryStatus.OWNED))
    db_session.commit()

    response = auth_client.get("/api/insights/accessories-without-owned-hardware")

    [item] = response.json()
    assert item["imageUrl"] == "/static/hardware-reference/nintendo-64.jpg"
    assert item["isCustom"] is False


def test_accessories_without_owned_hardware_flags_accessory_linked_to_unowned_device(
    auth_client, db_session, seed_accessory, seed_device
):
    db_session.add(UserAccessory(accessory_id=seed_accessory.id, status=LibraryStatus.OWNED))
    db_session.add(AccessoryDeviceLink(accessory_id=seed_accessory.id, device_id=seed_device.id))
    db_session.commit()

    response = auth_client.get("/api/insights/accessories-without-owned-hardware")

    [item] = response.json()
    assert item["id"] == seed_accessory.id


def test_accessories_without_owned_hardware_excludes_accessory_linked_to_owned_device(
    auth_client, db_session, seed_accessory, seed_device
):
    db_session.add(UserAccessory(accessory_id=seed_accessory.id, status=LibraryStatus.OWNED))
    db_session.add(AccessoryDeviceLink(accessory_id=seed_accessory.id, device_id=seed_device.id))
    db_session.add(UserDevice(device_id=seed_device.id, status=LibraryStatus.OWNED))
    db_session.commit()

    response = auth_client.get("/api/insights/accessories-without-owned-hardware")

    assert response.json() == []


def test_accessories_without_owned_hardware_excludes_wishlisted_accessory(auth_client, db_session, seed_accessory):
    db_session.add(UserAccessory(accessory_id=seed_accessory.id, status=LibraryStatus.WISHLIST))
    db_session.commit()

    response = auth_client.get("/api/insights/accessories-without-owned-hardware")

    assert response.json() == []


def test_on_sale_requires_auth(client):
    response = client.get("/api/insights/on-sale")

    assert response.status_code == 401


def test_on_sale_empty_when_nothing_wishlisted(auth_client):
    response = auth_client.get("/api/insights/on-sale")

    assert response.status_code == 200
    assert response.json() == []


def test_on_sale_lists_a_wishlisted_game_with_a_current_discount(auth_client, db_session, seed_game, seed_pc_platform):
    db_session.add(
        LibraryItem(
            game_id=seed_game.id,
            status=LibraryStatus.WISHLIST,
            target_price=20.0,
            track_for_sales=True,
            format=MediaFormat.DIGITAL,
            platform_id=seed_pc_platform.id,
        )
    )
    db_session.add(
        ItadPriceCache(
            game_id=seed_game.id,
            itad_game_id="itad-1",
            current_price_amount=14.99,
            current_price_currency="USD",
            current_shop_name="GOG",
            current_cut=40,
        )
    )
    db_session.commit()

    response = auth_client.get("/api/insights/on-sale")

    assert response.status_code == 200
    [item] = response.json()
    assert item["game"]["id"] == seed_game.id
    assert item["currentPriceAmount"] == 14.99
    assert item["currentShopName"] == "GOG"
    assert item["targetPrice"] == 20.0
    assert item["isTargetHit"] is True


def test_on_sale_matches_the_wishlisted_rows_own_storefront_not_the_cheapest_shop(
    auth_client, db_session, seed_game, seed_pc_platform
):
    """Regression test for a real reported bug: a game wishlisted on Steam showed as on sale
    at Epic Games Store on the On Sale page, because Epic happened to be cheaper than Steam
    right now — the price/shop shown must come from the row's own tracked storefront, not
    whichever shop ITAD reports as globally cheapest."""
    db_session.add(
        LibraryItem(
            game_id=seed_game.id,
            status=LibraryStatus.WISHLIST,
            track_for_sales=True,
            format=MediaFormat.DIGITAL,
            platform_id=seed_pc_platform.id,
            digital_storefront="Steam",
        )
    )
    db_session.add(
        ItadPriceCache(
            game_id=seed_game.id,
            itad_game_id="itad-1",
            current_price_amount=8.0,
            current_price_currency="USD",
            current_shop_name="Epic Games Store",
            current_cut=60,
            deals=[
                {"shop_name": "Steam", "price_amount": 12.0, "price_currency": "USD", "cut": 40},
                {"shop_name": "Epic Game Store", "price_amount": 8.0, "price_currency": "USD", "cut": 60},
            ],
        )
    )
    db_session.commit()

    response = auth_client.get("/api/insights/on-sale")

    assert response.status_code == 200
    [item] = response.json()
    assert item["currentShopName"] == "Steam"
    assert item["currentPriceAmount"] == 12.0
    assert item["currentCut"] == 40


def test_on_sale_excludes_a_wishlisted_row_whose_storefront_has_no_current_deal(
    auth_client, db_session, seed_game, seed_pc_platform
):
    """Same shape as the previous regression test, but this row's own storefront (Steam)
    isn't among ITAD's currently reported deals at all (only Epic Games Store is on sale
    right now) — must not show up as on sale just because some other shop has a discount."""
    db_session.add(
        LibraryItem(
            game_id=seed_game.id,
            status=LibraryStatus.WISHLIST,
            track_for_sales=True,
            format=MediaFormat.DIGITAL,
            platform_id=seed_pc_platform.id,
            digital_storefront="Steam",
        )
    )
    db_session.add(
        ItadPriceCache(
            game_id=seed_game.id,
            itad_game_id="itad-1",
            current_price_amount=8.0,
            current_shop_name="Epic Games Store",
            current_cut=60,
            deals=[{"shop_name": "Epic Game Store", "price_amount": 8.0, "price_currency": "USD", "cut": 60}],
        )
    )
    db_session.commit()

    response = auth_client.get("/api/insights/on-sale")

    assert response.json() == []


def test_on_sale_excludes_a_wishlist_row_with_tracking_off(auth_client, db_session, seed_game, seed_pc_platform):
    """Same shape as the "lists a wishlisted game" test above, but track_for_sales is
    explicitly off — proves a live cached discount stays hidden until the user opts in,
    not just that the refresh job skips fetching for it. (Wishlist rows auto-track by
    default, so the opt-out has to be explicit.)"""
    db_session.add(
        LibraryItem(
            game_id=seed_game.id,
            status=LibraryStatus.WISHLIST,
            format=MediaFormat.DIGITAL,
            platform_id=seed_pc_platform.id,
            track_for_sales=False,
        )
    )
    db_session.add(
        ItadPriceCache(game_id=seed_game.id, itad_game_id="itad-1", current_price_amount=14.99, current_cut=40)
    )
    db_session.commit()

    response = auth_client.get("/api/insights/on-sale")

    assert response.json() == []


def test_on_sale_excludes_a_game_with_no_current_discount(auth_client, db_session, seed_game, seed_pc_platform):
    db_session.add(
        LibraryItem(
            game_id=seed_game.id,
            status=LibraryStatus.WISHLIST,
            format=MediaFormat.DIGITAL,
            platform_id=seed_pc_platform.id,
        )
    )
    db_session.add(ItadPriceCache(game_id=seed_game.id, itad_game_id="itad-1", current_price_amount=None))
    db_session.commit()

    response = auth_client.get("/api/insights/on-sale")

    assert response.json() == []


def test_on_sale_is_not_target_hit_when_current_price_is_above_target(
    auth_client, db_session, seed_game, seed_pc_platform
):
    db_session.add(
        LibraryItem(
            game_id=seed_game.id,
            status=LibraryStatus.WISHLIST,
            target_price=5.0,
            track_for_sales=True,
            format=MediaFormat.DIGITAL,
            platform_id=seed_pc_platform.id,
        )
    )
    db_session.add(
        ItadPriceCache(game_id=seed_game.id, itad_game_id="itad-1", current_price_amount=14.99, current_cut=10)
    )
    db_session.commit()

    response = auth_client.get("/api/insights/on-sale")

    [item] = response.json()
    assert item["isTargetHit"] is False


def test_on_sale_excludes_an_owned_games_discount(auth_client, db_session, seed_game, seed_pc_platform):
    db_session.add(
        LibraryItem(
            game_id=seed_game.id,
            status=LibraryStatus.OWNED,
            format=MediaFormat.DIGITAL,
            platform_id=seed_pc_platform.id,
        )
    )
    db_session.add(
        ItadPriceCache(game_id=seed_game.id, itad_game_id="itad-1", current_price_amount=14.99, current_cut=40)
    )
    db_session.commit()

    response = auth_client.get("/api/insights/on-sale")

    assert response.json() == []


def test_on_sale_excludes_a_wishlist_row_on_a_non_itad_platform(auth_client, db_session, seed_game, seed_platform):
    """seed_platform is PlayStation 5 (slug "ps5") — ITAD doesn't cover it, so even a real
    current discount on the game (e.g. via its Steam release) must not be shown against a
    console wishlist row that could never actually redeem that deal."""
    db_session.add(
        LibraryItem(
            game_id=seed_game.id,
            status=LibraryStatus.WISHLIST,
            format=MediaFormat.DIGITAL,
            platform_id=seed_platform.id,
        )
    )
    db_session.add(
        ItadPriceCache(game_id=seed_game.id, itad_game_id="itad-1", current_price_amount=14.99, current_cut=40)
    )
    db_session.commit()

    response = auth_client.get("/api/insights/on-sale")

    assert response.json() == []


def test_on_sale_excludes_a_physical_wishlist_row_even_on_an_itad_platform(
    auth_client, db_session, seed_game, seed_pc_platform
):
    db_session.add(
        LibraryItem(
            game_id=seed_game.id,
            status=LibraryStatus.WISHLIST,
            format=MediaFormat.PHYSICAL,
            platform_id=seed_pc_platform.id,
        )
    )
    db_session.add(
        ItadPriceCache(game_id=seed_game.id, itad_game_id="itad-1", current_price_amount=14.99, current_cut=40)
    )
    db_session.commit()

    response = auth_client.get("/api/insights/on-sale")

    assert response.json() == []


def test_on_sale_excludes_a_wishlist_row_with_no_platform_set(auth_client, db_session, seed_game):
    db_session.add(LibraryItem(game_id=seed_game.id, status=LibraryStatus.WISHLIST, format=MediaFormat.DIGITAL))
    db_session.add(
        ItadPriceCache(game_id=seed_game.id, itad_game_id="itad-1", current_price_amount=14.99, current_cut=40)
    )
    db_session.commit()

    response = auth_client.get("/api/insights/on-sale")

    assert response.json() == []


def test_on_sale_includes_a_wishlisted_ps5_game_with_a_current_discount(
    auth_client, db_session, seed_game, seed_platform
):
    # conftest's seed_platform is "Sony PlayStation 5" (slug "ps5").
    db_session.add(
        LibraryItem(
            game_id=seed_game.id,
            status=LibraryStatus.WISHLIST,
            format=MediaFormat.DIGITAL,
            platform_id=seed_platform.id,
            target_price=25.0,
            track_for_sales=True,
        )
    )
    db_session.add(
        PlatPricesCache(
            game_id=seed_game.id,
            ppid="222",
            current_price_amount=19.99,
            current_price_currency="USD",
            current_shop_name="PlayStation Store",
            current_cut=50,
        )
    )
    db_session.commit()

    response = auth_client.get("/api/insights/on-sale")

    assert response.status_code == 200
    [item] = response.json()
    assert item["game"]["id"] == seed_game.id
    assert item["currentPriceAmount"] == 19.99
    assert item["currentShopName"] == "PlayStation Store"
    assert item["isTargetHit"] is True


def test_on_sale_merges_itad_and_platprices_rows_sorted_by_discount(
    auth_client, db_session, seed_pc_platform, seed_platform
):
    pc_game = Game(igdb_id=1, name="PC Game", slug="pc-game", category=GameCategory.MAIN_GAME)
    ps_game = Game(igdb_id=2, name="PS Game", slug="ps-game", category=GameCategory.MAIN_GAME)
    db_session.add(pc_game)
    db_session.add(ps_game)
    db_session.commit()
    db_session.add(
        LibraryItem(
            game_id=pc_game.id,
            status=LibraryStatus.WISHLIST,
            format=MediaFormat.DIGITAL,
            platform_id=seed_pc_platform.id,
            track_for_sales=True,
        )
    )
    db_session.add(
        LibraryItem(
            game_id=ps_game.id,
            status=LibraryStatus.WISHLIST,
            format=MediaFormat.DIGITAL,
            platform_id=seed_platform.id,
            track_for_sales=True,
        )
    )
    db_session.add(ItadPriceCache(game_id=pc_game.id, itad_game_id="itad-1", current_price_amount=10.0, current_cut=20))
    db_session.add(PlatPricesCache(game_id=ps_game.id, ppid="222", current_price_amount=10.0, current_cut=70))
    db_session.commit()

    response = auth_client.get("/api/insights/on-sale")

    assert response.status_code == 200
    body = response.json()
    assert [item["game"]["id"] for item in body] == [ps_game.id, pc_game.id]  # 70% before 20%


def test_on_sale_lists_a_wishlisted_switch_game_with_a_current_discount(auth_client, db_session, seed_game):
    switch = Platform(name="Nintendo Switch", slug="switch")
    db_session.add(switch)
    db_session.commit()
    db_session.add(
        LibraryItem(
            game_id=seed_game.id,
            status=LibraryStatus.WISHLIST,
            target_price=60.0,
            track_for_sales=True,
            format=MediaFormat.DIGITAL,
            platform_id=switch.id,
        )
    )
    db_session.add(
        NintendoPriceCache(
            game_id=seed_game.id,
            nsuid="70010000000153",
            current_price_amount=56.99,
            current_price_currency="CAD",
            current_shop_name="Nintendo eShop",
            current_cut=33,
            historical_low_amount=56.99,
            historical_low_currency="CAD",
            historical_low_shop_name="Nintendo eShop",
        )
    )
    db_session.commit()

    response = auth_client.get("/api/insights/on-sale")

    assert response.status_code == 200
    [item] = response.json()
    assert item["game"]["id"] == seed_game.id
    assert item["currentPriceAmount"] == 56.99
    assert item["currentPriceCurrency"] == "CAD"
    assert item["currentShopName"] == "Nintendo eShop"
    assert item["currentCut"] == 33
    assert item["historicalLowAmount"] == 56.99
    assert item["targetPrice"] == 60.0
    assert item["isTargetHit"] is True


def test_on_sale_merges_all_three_providers_sorted_by_discount(
    auth_client, db_session, seed_pc_platform, seed_platform
):
    pc_game = Game(igdb_id=1, name="PC Game", slug="pc-game", category=GameCategory.MAIN_GAME)
    ps_game = Game(igdb_id=2, name="PS Game", slug="ps-game", category=GameCategory.MAIN_GAME)
    switch_game = Game(igdb_id=3, name="Switch Game", slug="switch-game", category=GameCategory.MAIN_GAME)
    db_session.add(pc_game)
    db_session.add(ps_game)
    db_session.add(switch_game)
    switch = Platform(name="Nintendo Switch", slug="switch")
    db_session.add(switch)
    db_session.commit()
    db_session.add(
        LibraryItem(
            game_id=pc_game.id,
            status=LibraryStatus.WISHLIST,
            format=MediaFormat.DIGITAL,
            platform_id=seed_pc_platform.id,
            track_for_sales=True,
        )
    )
    db_session.add(
        LibraryItem(
            game_id=ps_game.id,
            status=LibraryStatus.WISHLIST,
            format=MediaFormat.DIGITAL,
            platform_id=seed_platform.id,
            track_for_sales=True,
        )
    )
    db_session.add(
        LibraryItem(
            game_id=switch_game.id,
            status=LibraryStatus.WISHLIST,
            format=MediaFormat.DIGITAL,
            platform_id=switch.id,
            track_for_sales=True,
        )
    )
    db_session.add(ItadPriceCache(game_id=pc_game.id, itad_game_id="itad-1", current_price_amount=10.0, current_cut=20))
    db_session.add(PlatPricesCache(game_id=ps_game.id, ppid="222", current_price_amount=10.0, current_cut=70))
    db_session.add(
        NintendoPriceCache(
            game_id=switch_game.id,
            nsuid="70010000000153",
            current_price_amount=10.0,
            current_cut=50,
            current_shop_name="Nintendo eShop",
        )
    )
    db_session.commit()

    response = auth_client.get("/api/insights/on-sale")

    assert response.status_code == 200
    body = response.json()
    assert [item["game"]["id"] for item in body] == [ps_game.id, switch_game.id, pc_game.id]  # 70% > 50% > 20%


def test_on_sale_excludes_a_wishlisted_switch_physical_row_even_with_a_cached_discount(
    auth_client, db_session, seed_game
):
    switch = Platform(name="Nintendo Switch", slug="switch")
    db_session.add(switch)
    db_session.commit()
    db_session.add(
        LibraryItem(
            game_id=seed_game.id,
            status=LibraryStatus.WISHLIST,
            track_for_sales=True,
            format=MediaFormat.PHYSICAL,
            platform_id=switch.id,
        )
    )
    db_session.add(
        NintendoPriceCache(
            game_id=seed_game.id,
            nsuid="70010000000153",
            current_price_amount=56.99,
            current_cut=33,
        )
    )
    db_session.commit()

    response = auth_client.get("/api/insights/on-sale")

    assert response.status_code == 200
    assert response.json() == []


def test_on_sale_excludes_a_wishlisted_ps5_physical_row_even_with_a_cached_discount(
    auth_client, db_session, seed_game, seed_platform
):
    db_session.add(
        LibraryItem(
            game_id=seed_game.id,
            status=LibraryStatus.WISHLIST,
            format=MediaFormat.PHYSICAL,
            platform_id=seed_platform.id,
        )
    )
    db_session.add(PlatPricesCache(game_id=seed_game.id, ppid="222", current_price_amount=19.99, current_cut=50))
    db_session.commit()

    response = auth_client.get("/api/insights/on-sale")

    assert response.json() == []


def test_ignoring_a_duplicate_group_accepts_the_frontend_camelcase_payload(
    auth_client, db_session, seed_game, seed_platform, seed_region
):
    # Regression test: the frontend posts camelCase (gameId/platformId/regionId),
    # and the request model used to be plain snake_case BaseModel — pydantic
    # dropped those fields as unknown, game_id went missing, and every ignore
    # failed with 422 while the snake_case backend tests still passed.
    _seed_duplicate_group(db_session, seed_game, seed_platform, seed_region)

    response = auth_client.post(
        "/api/insights/duplicate-library-items/ignore",
        json={
            "gameId": seed_game.id,
            "status": "owned",
            "platformId": seed_platform.id,
            "regionId": seed_region.id,
            "format": None,
            "edition": None,
        },
    )

    assert response.status_code == 200
    assert response.json()["gameId"] == seed_game.id
    assert auth_client.get("/api/insights/duplicate-library-items").json() == []


def test_attention_counts_requires_auth(client):
    response = client.get("/api/insights/attention-counts")

    assert response.status_code == 401


def test_attention_counts_match_the_full_endpoints(
    auth_client, db_session, seed_game, seed_platform, seed_pc_platform, seed_accessory
):
    # One of each: a duplicate group (NULL platform, so the GROUP BY's NULL
    # handling is exercised too), a missing addon, an orphaned accessory, and
    # an on-sale wishlisted game.
    db_session.add(LibraryItem(game_id=seed_game.id, status=LibraryStatus.WISHLIST))
    db_session.add(LibraryItem(game_id=seed_game.id, status=LibraryStatus.WISHLIST))
    addon = Game(
        igdb_id=9001, name="Test Game DLC", category=GameCategory.DLC_ADDON, parent_game_id=seed_game.id
    )
    db_session.add(addon)
    db_session.add(
        LibraryItem(game_id=seed_game.id, platform_id=seed_platform.id, status=LibraryStatus.OWNED)
    )
    db_session.add(UserAccessory(accessory_id=seed_accessory.id, status=LibraryStatus.OWNED))
    db_session.add(
        LibraryItem(
            game_id=seed_game.id,
            status=LibraryStatus.WISHLIST,
            target_price=20.0,
            track_for_sales=True,
            format=MediaFormat.DIGITAL,
            platform_id=seed_pc_platform.id,
        )
    )
    db_session.add(
        ItadPriceCache(
            game_id=seed_game.id,
            itad_game_id="itad-1",
            current_price_amount=14.99,
            current_price_currency="USD",
            current_shop_name="GOG",
            current_cut=40,
        )
    )
    db_session.commit()

    counts = auth_client.get("/api/insights/attention-counts").json()

    assert counts == {"missingAddons": 1, "duplicates": 1, "orphans": 1, "onSale": 1}
    # The counts are the full endpoints' lengths, not a second definition.
    assert len(auth_client.get("/api/insights/missing-addons").json()) == counts["missingAddons"]
    assert len(auth_client.get("/api/insights/duplicate-library-items").json()) == counts["duplicates"]
    assert (
        len(auth_client.get("/api/insights/accessories-without-owned-hardware").json())
        == counts["orphans"]
    )
    assert len(auth_client.get("/api/insights/on-sale").json()) == counts["onSale"]


def test_attention_counts_excludes_ignored_duplicate_groups(auth_client, db_session, seed_game):
    db_session.add(LibraryItem(game_id=seed_game.id, status=LibraryStatus.WISHLIST))
    db_session.add(LibraryItem(game_id=seed_game.id, status=LibraryStatus.WISHLIST))
    db_session.commit()

    response = auth_client.post(
        "/api/insights/duplicate-library-items/ignore",
        json={
            "gameId": seed_game.id,
            "status": "wishlist",
            "platformId": None,
            "regionId": None,
            "format": None,
            "edition": None,
        },
    )
    assert response.status_code == 200

    counts = auth_client.get("/api/insights/attention-counts").json()

    assert counts["duplicates"] == 0
