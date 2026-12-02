from datetime import UTC, date, datetime, timedelta

from app.models.catalog import Game, GameCategory
from app.models.hardware import HardwareReferenceEntry, UserAccessory, UserDevice
from app.models.library import GameProgress, LibraryItem, LibraryStatus, MediaFormat, PlayStatus


def _link_device_to_reference(db_session, device, release_date: date) -> None:
    """Devices have no release_date column of their own — a device's release date for the
    release calendar always comes from its linked HardwareReferenceEntry."""
    entry = HardwareReferenceEntry(
        brand="Sony",
        generation="PlayStation 5",
        artefact="PlayStation 5",
        official_name=f"Sony PlayStation 5 (test ref {release_date.isoformat()})",
        category="Console",
        type="Device",
        release_date=release_date.isoformat(),
        discontinued=False,
    )
    db_session.add(entry)
    db_session.flush()
    device.hardware_reference_entry_id = entry.id
    db_session.commit()


def _future_timestamp(days: int) -> int:
    return int((datetime.now(UTC) + timedelta(days=days)).timestamp())


def _past_timestamp(days: int) -> int:
    return int((datetime.now(UTC) - timedelta(days=days)).timestamp())


def test_stats_requires_auth(client):
    response = client.get("/api/dashboard/stats")

    assert response.status_code == 401


def test_stats_on_empty_library(auth_client):
    response = auth_client.get("/api/dashboard/stats")

    assert response.status_code == 200
    body = response.json()
    assert body["totalOwned"] == 0
    assert body["totalWishlisted"] == 0
    assert body["totalPlaytimeMinutes"] == 0
    assert body["averageRating"] is None
    assert body["recentlyAdded"] == []
    assert body["recentlyPlayed"] == []


def test_stats_counts_and_breakdowns(auth_client, db_session, seed_game, seed_platform):
    db_session.add(
        LibraryItem(
            game_id=seed_game.id,
            platform_id=seed_platform.id,
            status=LibraryStatus.OWNED,
            format=MediaFormat.DIGITAL,
        )
    )
    other_game = Game(igdb_id=5005, name="Wishlisted Game", category=GameCategory.MAIN_GAME)
    db_session.add(other_game)
    db_session.commit()
    db_session.add(
        LibraryItem(game_id=other_game.id, status=LibraryStatus.WISHLIST, format=MediaFormat.PHYSICAL)
    )
    db_session.add(
        GameProgress(
            game_id=seed_game.id,
            platform_id=seed_platform.id,
            play_status=PlayStatus.PLAYING,
            playtime_minutes=120,
            rating=8,
        )
    )
    db_session.commit()

    response = auth_client.get("/api/dashboard/stats")

    body = response.json()
    assert body["totalOwned"] == 1
    assert body["totalWishlisted"] == 1
    assert body["totalTracked"] == 2
    assert body["totalPlaytimeMinutes"] == 120
    assert body["averageRating"] == 8
    # other_game has no progress row at all, so it derives to "none" — every browsable
    # top-level game gets counted now, not just ones with an existing GameProgress row.
    assert body["playStatusBreakdown"] == {"playing": 1, "none": 1}
    assert {p["name"]: p["count"] for p in body["platformBreakdown"]} == {seed_platform.name: 1}
    assert {f["name"]: f["count"] for f in body["formatBreakdown"]} == {"digital": 1, "physical": 1}


def test_stats_exclude_missing_games(auth_client, db_session, seed_game, seed_platform):
    from app.models.catalog import GameGenre, Genre

    # Owned: counts. Manually added and unowned: counts (greyscale, but not
    # "missing" — it was never auto-discovered). Wishlisted discovery: counts.
    db_session.add(LibraryItem(game_id=seed_game.id, platform_id=seed_platform.id, status=LibraryStatus.OWNED))
    manual_game = Game(name="Manual Game", category=GameCategory.MAIN_GAME)
    db_session.add(manual_game)
    discovered = Game(igdb_id=6006, name="Discovered Game", category=GameCategory.MAIN_GAME)
    db_session.add(discovered)
    db_session.commit()
    db_session.add(LibraryItem(game_id=discovered.id, status=LibraryStatus.WISHLIST))
    # Unclaimed discovery: auto-discovered, no owned/wishlisted copy — missing,
    # so it must count toward no metric at all.
    missing_game = Game(
        igdb_id=7007, name="Missing Game", category=GameCategory.MAIN_GAME, auto_discovered=True
    )
    db_session.add(missing_game)
    db_session.commit()
    # A genre only the missing game carries: it must not appear in the breakdown.
    genre = Genre(name="Missing Only Genre")
    db_session.add(genre)
    db_session.flush()
    db_session.add(GameGenre(game_id=missing_game.id, genre_id=genre.id))
    db_session.commit()

    response = auth_client.get("/api/dashboard/stats")

    body = response.json()
    assert body["totalOwned"] == 1
    assert body["totalWishlisted"] == 1
    assert body["totalTracked"] == 3
    assert body["playStatusBreakdown"] == {"none": 3}
    assert "Missing Only Genre" not in {g["name"] for g in body["genreBreakdown"]}
    assert missing_game.id not in [g["id"] for g in body["recentlyAdded"]]


def test_stats_playtime_and_rating_exclude_missing_games(auth_client, db_session, seed_game, seed_platform):
    db_session.add(LibraryItem(game_id=seed_game.id, platform_id=seed_platform.id, status=LibraryStatus.OWNED))
    db_session.add(
        GameProgress(game_id=seed_game.id, platform_id=seed_platform.id, playtime_minutes=60, rating=4.0)
    )
    # Unclaimed discovery with progress rows of its own (claim → log playtime →
    # delete the copy leaves progress behind): its totals must not leak in.
    missing_game = Game(
        igdb_id=7007, name="Missing Game", category=GameCategory.MAIN_GAME, auto_discovered=True
    )
    db_session.add(missing_game)
    db_session.commit()
    db_session.add(
        GameProgress(game_id=missing_game.id, platform_id=seed_platform.id, playtime_minutes=100, rating=5.0)
    )
    db_session.commit()

    body = auth_client.get("/api/dashboard/stats").json()

    assert body["totalPlaytimeMinutes"] == 60
    assert body["averageRating"] == 4.0


def test_stats_recently_added_and_recently_played(auth_client, db_session, seed_game, seed_platform):
    db_session.add(
        GameProgress(game_id=seed_game.id, platform_id=seed_platform.id, last_played_at=datetime.now(UTC).date())
    )
    db_session.commit()

    response = auth_client.get("/api/dashboard/stats")

    body = response.json()
    assert [g["id"] for g in body["recentlyAdded"]] == [seed_game.id]
    assert [g["id"] for g in body["recentlyPlayed"]] == [seed_game.id]


def test_stats_recently_added_excludes_hidden_games(auth_client, db_session, seed_game):
    hidden_game = Game(
        igdb_id=1002,
        name="Hidden Game",
        slug="hidden-game",
        category=GameCategory.MAIN_GAME,
        hide_from_public=True,
    )
    db_session.add(hidden_game)
    db_session.commit()

    response = auth_client.get("/api/dashboard/stats")

    assert [g["id"] for g in response.json()["recentlyAdded"]] == [seed_game.id]


def test_stats_recently_played_excludes_hidden_games(auth_client, db_session, seed_game, seed_platform):
    hidden_game = Game(
        igdb_id=1002,
        name="Hidden Game",
        slug="hidden-game",
        category=GameCategory.MAIN_GAME,
        hide_from_public=True,
    )
    db_session.add(hidden_game)
    db_session.commit()
    db_session.add(
        GameProgress(game_id=seed_game.id, platform_id=seed_platform.id, last_played_at=datetime.now(UTC).date())
    )
    db_session.add(
        GameProgress(game_id=hidden_game.id, platform_id=seed_platform.id, last_played_at=datetime.now(UTC).date())
    )
    db_session.commit()

    response = auth_client.get("/api/dashboard/stats")

    assert [g["id"] for g in response.json()["recentlyPlayed"]] == [seed_game.id]


def test_stats_wishlisted_games_carry_wishlist_formats(auth_client, db_session, seed_game, seed_platform):
    db_session.add(
        LibraryItem(
            game_id=seed_game.id,
            platform_id=seed_platform.id,
            status=LibraryStatus.WISHLIST,
            format=MediaFormat.PHYSICAL,
        )
    )
    digital_wish = Game(igdb_id=1002, name="Digital Wish", slug="digital-wish", category=GameCategory.MAIN_GAME)
    owned_game = Game(igdb_id=1003, name="Owned Game", slug="owned-game", category=GameCategory.MAIN_GAME)
    hidden_wish = Game(
        igdb_id=1004,
        name="Hidden Wish",
        slug="hidden-wish",
        category=GameCategory.MAIN_GAME,
        hide_from_public=True,
    )
    db_session.add(digital_wish)
    db_session.add(owned_game)
    db_session.add(hidden_wish)
    db_session.commit()
    db_session.add(
        LibraryItem(
            game_id=digital_wish.id,
            platform_id=seed_platform.id,
            status=LibraryStatus.WISHLIST,
            format=MediaFormat.DIGITAL,
        )
    )
    db_session.add(
        LibraryItem(
            game_id=hidden_wish.id,
            platform_id=seed_platform.id,
            status=LibraryStatus.WISHLIST,
            format=MediaFormat.PHYSICAL,
        )
    )
    db_session.add(
        LibraryItem(
            game_id=owned_game.id,
            platform_id=seed_platform.id,
            status=LibraryStatus.OWNED,
            format=MediaFormat.DIGITAL,
        )
    )
    db_session.commit()

    response = auth_client.get("/api/dashboard/stats")

    wishlisted = {game["id"]: game for game in response.json()["wishlistedGames"]}
    assert wishlisted[seed_game.id]["formats"] == ["physical"]
    assert wishlisted[digital_wish.id]["formats"] == ["digital"]
    assert owned_game.id not in wishlisted
    assert hidden_wish.id not in wishlisted


def test_stats_recently_added_excludes_games_added_over_two_weeks_ago(auth_client, db_session):
    db_session.add(
        Game(
            igdb_id=9001,
            name="Old Game",
            category=GameCategory.MAIN_GAME,
            created_at=datetime.now(UTC) - timedelta(days=15),
        )
    )
    db_session.commit()

    response = auth_client.get("/api/dashboard/stats")

    assert response.json()["recentlyAdded"] == []


def test_stats_recently_added_caps_at_twenty(auth_client, db_session):
    for index in range(21):
        db_session.add(Game(igdb_id=9100 + index, name=f"Game {index}", category=GameCategory.MAIN_GAME))
    db_session.commit()

    response = auth_client.get("/api/dashboard/stats")

    assert len(response.json()["recentlyAdded"]) == 20


def test_release_calendar_requires_auth(client):
    response = client.get("/api/dashboard/release-calendar")

    assert response.status_code == 401


def test_release_calendar_includes_future_wishlisted_game(auth_client, db_session, seed_game):
    seed_game.first_release_date = _future_timestamp(30)
    db_session.add(LibraryItem(game_id=seed_game.id, status=LibraryStatus.WISHLIST))
    db_session.commit()

    response = auth_client.get("/api/dashboard/release-calendar")

    assert response.status_code == 200
    [item] = response.json()
    assert item["kind"] == "game"
    assert item["game"]["id"] == seed_game.id


def test_release_calendar_excludes_past_releases(auth_client, db_session, seed_game):
    seed_game.first_release_date = _past_timestamp(30)
    db_session.add(LibraryItem(game_id=seed_game.id, status=LibraryStatus.WISHLIST))
    db_session.commit()

    response = auth_client.get("/api/dashboard/release-calendar")

    assert response.json() == []


def test_release_calendar_excludes_games_not_in_library(auth_client, db_session, seed_game):
    seed_game.first_release_date = _future_timestamp(30)
    db_session.commit()

    response = auth_client.get("/api/dashboard/release-calendar")

    assert response.json() == []


def test_release_calendar_orders_soonest_first(auth_client, db_session, seed_game):
    later_game = Game(
        igdb_id=5006, name="Later Game", category=GameCategory.MAIN_GAME, first_release_date=_future_timestamp(90)
    )
    db_session.add(later_game)
    seed_game.first_release_date = _future_timestamp(10)
    db_session.commit()
    db_session.add(LibraryItem(game_id=seed_game.id, status=LibraryStatus.WISHLIST))
    db_session.add(LibraryItem(game_id=later_game.id, status=LibraryStatus.WISHLIST))
    db_session.commit()

    response = auth_client.get("/api/dashboard/release-calendar")

    assert [item["game"]["id"] for item in response.json()] == [seed_game.id, later_game.id]


def test_release_calendar_includes_future_wishlisted_device(auth_client, db_session, seed_device):
    _link_device_to_reference(db_session, seed_device, date.today() + timedelta(days=30))
    db_session.add(UserDevice(device_id=seed_device.id, status=LibraryStatus.WISHLIST))
    db_session.commit()

    response = auth_client.get("/api/dashboard/release-calendar")

    [item] = response.json()
    assert item["kind"] == "device"
    assert item["device"]["id"] == seed_device.id


def test_release_calendar_includes_future_wishlisted_accessory(auth_client, db_session, seed_accessory):
    # Year-only precision means "future" can only be checked at year granularity — a
    # same-year release can't be reliably distinguished as upcoming vs. already past.
    seed_accessory.release_date = date.today().year + 1
    db_session.add(UserAccessory(accessory_id=seed_accessory.id, status=LibraryStatus.WISHLIST))
    db_session.commit()

    response = auth_client.get("/api/dashboard/release-calendar")

    [item] = response.json()
    assert item["kind"] == "accessory"
    assert item["accessory"]["id"] == seed_accessory.id


def test_release_calendar_excludes_hardware_not_owned_or_wishlisted(auth_client, db_session, seed_device):
    _link_device_to_reference(db_session, seed_device, date.today() + timedelta(days=30))

    response = auth_client.get("/api/dashboard/release-calendar")

    assert response.json() == []


def test_release_calendar_excludes_past_hardware_releases(auth_client, db_session, seed_device):
    _link_device_to_reference(db_session, seed_device, date.today() - timedelta(days=30))
    db_session.add(UserDevice(device_id=seed_device.id, status=LibraryStatus.WISHLIST))
    db_session.commit()

    response = auth_client.get("/api/dashboard/release-calendar")

    assert response.json() == []


def test_release_calendar_sorts_games_and_hardware_together_by_date(auth_client, db_session, seed_game, seed_device):
    seed_game.first_release_date = _future_timestamp(30)
    _link_device_to_reference(db_session, seed_device, date.today() + timedelta(days=10))
    db_session.add(LibraryItem(game_id=seed_game.id, status=LibraryStatus.WISHLIST))
    db_session.add(UserDevice(device_id=seed_device.id, status=LibraryStatus.WISHLIST))
    db_session.commit()

    response = auth_client.get("/api/dashboard/release-calendar")

    kinds = [item["kind"] for item in response.json()]
    assert kinds == ["device", "game"]


def test_stats_now_playing_lists_playing_games_in_name_order(
    auth_client, db_session, seed_game, seed_platform, seed_pc_platform
):
    # Multi-platform: PLAYING on PS5 + BACKLOG on PC still counts once, as playing.
    db_session.add(
        GameProgress(game_id=seed_game.id, platform_id=seed_platform.id, play_status=PlayStatus.PLAYING)
    )
    db_session.add(
        GameProgress(game_id=seed_game.id, platform_id=seed_pc_platform.id, play_status=PlayStatus.BACKLOG)
    )
    alpha = Game(igdb_id=1002, name="Alpha", slug="alpha", category=GameCategory.MAIN_GAME)
    zulu = Game(igdb_id=1003, name="Zulu", slug="zulu", category=GameCategory.MAIN_GAME)
    backlog_only = Game(igdb_id=1004, name="Mike", slug="mike", category=GameCategory.MAIN_GAME)
    db_session.add(alpha)
    db_session.add(zulu)
    db_session.add(backlog_only)
    db_session.commit()
    db_session.add(GameProgress(game_id=alpha.id, platform_id=seed_platform.id, play_status=PlayStatus.PLAYING))
    db_session.add(GameProgress(game_id=zulu.id, platform_id=seed_platform.id, play_status=PlayStatus.PLAYING))
    db_session.add(
        GameProgress(game_id=backlog_only.id, platform_id=seed_platform.id, play_status=PlayStatus.BACKLOG)
    )
    db_session.commit()

    body = auth_client.get("/api/dashboard/stats").json()

    # Same games, same A-Z order, as the games list's playStatuses=playing filter.
    assert [game["name"] for game in body["nowPlaying"]] == ["Alpha", "Test Game", "Zulu"]


def test_stats_wishlisted_caps_at_forty_and_keeps_total_count(auth_client, db_session, seed_platform):
    # Staggered created_at so the newest-first order is deterministic even
    # though the rows are created in one commit.
    for index in range(41):
        game = Game(
            igdb_id=9200 + index,
            name=f"Wish {index}",
            slug=f"wish-{index}",
            category=GameCategory.MAIN_GAME,
            created_at=datetime.now(UTC) - timedelta(minutes=41 - index),
        )
        db_session.add(game)
        db_session.flush()
        db_session.add(
            LibraryItem(
                game_id=game.id,
                platform_id=seed_platform.id,
                status=LibraryStatus.WISHLIST,
                format=MediaFormat.DIGITAL,
            )
        )
    db_session.commit()

    body = auth_client.get("/api/dashboard/stats").json()

    assert len(body["wishlistedGames"]) == 40
    assert body["totalWishlisted"] == 41
    # The cap keeps the newest 40 (newest first) — the oldest wish drops out.
    assert [game["name"] for game in body["wishlistedGames"]][0] == "Wish 40"
    assert "Wish 0" not in [game["name"] for game in body["wishlistedGames"]]


def test_stats_wishlisted_physical_games_lists_physical_only(auth_client, db_session, seed_game, seed_platform):
    db_session.add(
        LibraryItem(
            game_id=seed_game.id,
            platform_id=seed_platform.id,
            status=LibraryStatus.WISHLIST,
            format=MediaFormat.PHYSICAL,
        )
    )
    digital_wish = Game(
        igdb_id=1002, name="Digital Wish", slug="digital-wish", category=GameCategory.MAIN_GAME
    )
    hidden_wish = Game(
        igdb_id=1003,
        name="Hidden Wish",
        slug="hidden-wish",
        category=GameCategory.MAIN_GAME,
        hide_from_public=True,
    )
    db_session.add(digital_wish)
    db_session.add(hidden_wish)
    db_session.commit()
    db_session.add(
        LibraryItem(
            game_id=digital_wish.id,
            platform_id=seed_platform.id,
            status=LibraryStatus.WISHLIST,
            format=MediaFormat.DIGITAL,
        )
    )
    db_session.add(
        LibraryItem(
            game_id=hidden_wish.id,
            platform_id=seed_platform.id,
            status=LibraryStatus.WISHLIST,
            format=MediaFormat.PHYSICAL,
        )
    )
    db_session.commit()

    body = auth_client.get("/api/dashboard/stats").json()

    assert [game["id"] for game in body["wishlistedPhysicalGames"]] == [seed_game.id]
    assert {game["id"] for game in body["wishlistedGames"]} == {seed_game.id, digital_wish.id}
    assert body["wishlistedPhysicalGames"][0]["formats"] == ["physical"]


def test_stats_play_status_breakdown_groups_by_representative_status(
    auth_client, db_session, seed_game, seed_platform, seed_pc_platform
):
    # One game with progress on two platforms counts once, under its
    # representative (highest-priority) status — PLAYING beats COMPLETED.
    db_session.add(
        GameProgress(game_id=seed_game.id, platform_id=seed_platform.id, play_status=PlayStatus.PLAYING)
    )
    db_session.add(
        GameProgress(game_id=seed_game.id, platform_id=seed_pc_platform.id, play_status=PlayStatus.COMPLETED)
    )
    backlog_game = Game(
        igdb_id=1002, name="Backlog Game", slug="backlog-game", category=GameCategory.MAIN_GAME
    )
    db_session.add(backlog_game)
    db_session.commit()
    db_session.add(
        GameProgress(game_id=backlog_game.id, platform_id=seed_platform.id, play_status=PlayStatus.BACKLOG)
    )
    db_session.commit()

    body = auth_client.get("/api/dashboard/stats").json()

    assert body["playStatusBreakdown"] == {"playing": 1, "backlog": 1}
