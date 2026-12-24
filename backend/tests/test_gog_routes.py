import copy
import time
from datetime import date

import httpx
import pytest
import respx
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.main import UploadsStaticFiles
from app.models.catalog import Game, GameCategory, Platform
from app.models.gog import GogDownload, GogDownloadStatus, GogLibraryEntry, GogWishlistEntry
from app.models.library import LibraryItem, LibraryStatus, MediaFormat
from app.services import gog_download_service
from app.services.gog_client import GOG_API_BASE, GOG_AUTH_BASE, GOG_EMBED_BASE, GOG_USERS_BASE

PRODUCT_ID = 1207658695
TOKEN_PAYLOAD = {
    "access_token": "access-1",
    "expires_in": 3600,
    "token_type": "Bearer",
    "refresh_token": "refresh-1",
    "user_id": "424242",
    "session_id": "session-1",
}
PRODUCT_PAYLOAD = {
    "id": PRODUCT_ID,
    "title": "The Witcher 3",
    "downloads": {
        "installers": [
            {
                "id": "installer_windows_en",
                "os": "windows",
                "language": "en",
                "version": "1.32",
                "total_size": 20,
                "files": [
                    {
                        "id": "en1installer0",
                        "size": 20,
                        "downlink": f"{GOG_API_BASE}/products/{PRODUCT_ID}/downlink/installer/en1installer0",
                    }
                ],
            }
        ],
        "patches": [],
        "language_packs": [],
    },
    "expanded_dlcs": [],
}
INSTALLER_BYTES = b"fake-installer-bytes"


def _seed_matched_entry(db_session, gog_product_id=PRODUCT_ID, dismissed=False):
    game = Game(igdb_id=233, name="The Witcher 3", slug="the-witcher-3", category=GameCategory.MAIN_GAME)
    db_session.add(game)
    db_session.commit()
    entry = GogLibraryEntry(
        gog_product_id=gog_product_id,
        gog_name="The Witcher 3",
        game_id=game.id,
        dismissed=dismissed,
    )
    db_session.add(entry)
    db_session.commit()
    return game


def _seed_gog_platform(db_session, name="GOG Galaxy"):
    platform = Platform(name=name, slug="gog-galaxy")
    db_session.add(platform)
    db_session.commit()
    return platform


def _seed_gog_library_item(db_session, game, platform):
    db_session.add(
        LibraryItem(
            game_id=game.id,
            platform_id=platform.id,
            status=LibraryStatus.OWNED,
            format=MediaFormat.DIGITAL,
            digital_storefront="GOG",
        )
    )
    db_session.commit()


def _seed_matched_wishlist_entry(db_session, gog_product_id=PRODUCT_ID, dismissed=False):
    game = Game(igdb_id=233, name="The Witcher 3", slug="the-witcher-3", category=GameCategory.MAIN_GAME)
    db_session.add(game)
    db_session.commit()
    entry = GogWishlistEntry(
        gog_product_id=gog_product_id,
        gog_name="The Witcher 3",
        game_id=game.id,
        dismissed=dismissed,
    )
    db_session.add(entry)
    db_session.commit()
    return game


def _seed_gog_wishlist_item(db_session, game, platform):
    db_session.add(
        LibraryItem(
            game_id=game.id,
            platform_id=platform.id,
            status=LibraryStatus.WISHLIST,
            format=MediaFormat.DIGITAL,
            digital_storefront="GOG",
        )
    )
    db_session.commit()


def _configure_gog(test_user, db_session):
    test_user.gog_refresh_token = "test-refresh-token"
    db_session.commit()


def test_get_gog_entries_requires_auth(client):
    response = client.get("/api/integrations/gog/entries")

    assert response.status_code == 401


def test_get_gog_entries_reports_new_for_a_matched_untracked_game(auth_client, db_session):
    _seed_matched_entry(db_session)

    [entry] = auth_client.get("/api/integrations/gog/entries").json()

    assert entry["status"] == "new"
    assert entry["gogProductId"] == PRODUCT_ID
    assert entry["gameName"] == "The Witcher 3"


def test_get_gog_entries_reports_up_to_date_for_a_synced_game(auth_client, db_session):
    game = _seed_matched_entry(db_session)
    platform = _seed_gog_platform(db_session)
    _seed_gog_library_item(db_session, game, platform)

    [entry] = auth_client.get("/api/integrations/gog/entries").json()

    assert entry["status"] == "up_to_date"


def test_get_gog_entries_reports_no_match_for_an_unmatched_entry(auth_client, db_session):
    game = Game(igdb_id=233, name="The Witcher 3", slug="the-witcher-3", category=GameCategory.MAIN_GAME)
    db_session.add(game)
    db_session.commit()
    db_session.add(GogLibraryEntry(gog_product_id=PRODUCT_ID, gog_name="The Witcher 3", game_id=None))
    db_session.commit()

    [entry] = auth_client.get("/api/integrations/gog/entries").json()

    assert entry["status"] == "no_match"
    assert entry["gameId"] is None


def test_get_gog_entries_reports_ignored_entries_but_still_lists_them(auth_client, db_session):
    _seed_matched_entry(db_session, dismissed=True)

    [entry] = auth_client.get("/api/integrations/gog/entries").json()

    assert entry["status"] == "ignored"


def test_sync_gog_entries_creates_library_item_on_the_gog_galaxy_platform(auth_client, db_session):
    game = _seed_matched_entry(db_session)

    response = auth_client.post("/api/integrations/gog/sync", json={"gogProductIds": [PRODUCT_ID]})

    assert response.status_code == 200
    assert response.json() == {"synced": 1, "failed": 0, "failures": []}
    platforms = db_session.query(Platform).filter_by(slug="gog-galaxy").all()
    assert len(platforms) == 1
    assert platforms[0].name == "GOG Galaxy"
    item = (
        db_session.query(LibraryItem)
        .filter_by(game_id=game.id, platform_id=platforms[0].id)
        .one()
    )
    assert item.status == LibraryStatus.OWNED
    assert item.format == MediaFormat.DIGITAL
    assert item.digital_storefront == "GOG"
    # GOG's library endpoint has no purchase date in its product objects, so a
    # synced copy is stamped with the day it entered the library.
    assert item.acquired_at == date.today()


def test_sync_gog_entries_reuses_an_existing_gog_galaxy_platform(auth_client, db_session):
    _seed_matched_entry(db_session)
    platform = _seed_gog_platform(db_session, name="GOG")

    response = auth_client.post("/api/integrations/gog/sync", json={"gogProductIds": [PRODUCT_ID]})

    assert response.status_code == 200
    assert db_session.query(Platform).filter_by(slug="gog-galaxy").count() == 1
    assert db_session.query(LibraryItem).filter_by(platform_id=platform.id).count() == 1


def test_relink_gog_entry_onto_a_game_linked_elsewhere_conflicts(auth_client, db_session):
    game_a = _seed_matched_entry(db_session, gog_product_id=PRODUCT_ID)
    game_b = Game(igdb_id=245, name="Cyberpunk 2077", slug="cyberpunk-2077", category=GameCategory.MAIN_GAME)
    db_session.add(game_b)
    db_session.commit()
    db_session.add(GogLibraryEntry(gog_product_id=1207658885, gog_name="Cyberpunk 2077", game_id=game_b.id))
    db_session.commit()

    response = auth_client.post(f"/api/integrations/gog/{PRODUCT_ID}/relink", json={"gameId": game_b.id})

    assert response.status_code == 409
    assert game_a.id != game_b.id


def test_ignore_and_unignore_gog_entry(auth_client, db_session):
    _seed_matched_entry(db_session)

    ignored = auth_client.post(f"/api/integrations/gog/{PRODUCT_ID}/ignore").json()
    assert ignored["status"] == "ignored"

    restored = auth_client.post(f"/api/integrations/gog/{PRODUCT_ID}/unignore").json()
    assert restored["status"] == "new"


@respx.mock
def test_connect_gog_saves_token_and_username(auth_client, db_session, test_user):
    respx.get(f"{GOG_AUTH_BASE}/token").mock(return_value=httpx.Response(200, json=TOKEN_PAYLOAD))
    respx.get(f"{GOG_USERS_BASE}/users/424242").mock(
        return_value=httpx.Response(200, json={"username": "Flyingfox"})
    )

    response = auth_client.post(
        "/api/integrations/gog/connect",
        json={"redirectUrl": "https://embed.gog.com/on_login_success?origin=client&code=auth-code-123"},
    )

    assert response.status_code == 200
    assert response.json() == {
        "configured": True,
        "username": "Flyingfox",
        "authorizeUrl": "https://auth.gog.com/auth?client_id=46899977096215655&redirect_uri=https://embed.gog.com/on_login_success?origin=client&response_type=code&layout=client2",
    }
    db_session.expire_all()
    assert test_user.gog_refresh_token == "refresh-1"
    assert test_user.gog_user_id == "424242"
    assert test_user.gog_username == "Flyingfox"


@respx.mock
def test_connect_gog_rejects_a_bad_code(auth_client):
    respx.get(f"{GOG_AUTH_BASE}/token").mock(return_value=httpx.Response(400, json={"error": "invalid_grant"}))

    response = auth_client.post(
        "/api/integrations/gog/connect",
        json={"redirectUrl": "https://embed.gog.com/on_login_success?origin=client&code=bad-code"},
    )

    assert response.status_code == 422


def test_disconnect_gog_clears_the_saved_login(auth_client, db_session, test_user):
    _configure_gog(test_user, db_session)
    test_user.gog_username = "Flyingfox"
    db_session.commit()

    response = auth_client.post("/api/integrations/gog/disconnect")

    assert response.status_code == 200
    assert response.json()["configured"] is False
    assert response.json()["username"] is None
    db_session.expire_all()
    assert test_user.gog_refresh_token is None


def test_get_installers_requires_a_gog_imported_game(auth_client, db_session):
    # No GOG entry at all.
    response = auth_client.get("/api/integrations/gog/games/1/installers")

    assert response.status_code == 404


def test_get_installers_requires_the_game_to_be_synced(auth_client, db_session):
    _seed_matched_entry(db_session)

    response = auth_client.get("/api/integrations/gog/games/1/installers")

    assert response.status_code == 404


@respx.mock
def test_get_installers_lists_groups_with_download_states(auth_client, db_session, test_user):
    game = _seed_matched_entry(db_session)
    platform = _seed_gog_platform(db_session)
    _seed_gog_library_item(db_session, game, platform)
    _configure_gog(test_user, db_session)
    respx.get(f"{GOG_AUTH_BASE}/token").mock(return_value=httpx.Response(200, json=TOKEN_PAYLOAD))
    respx.get(f"{GOG_EMBED_BASE}/account/getFilteredProducts").mock(
        return_value=httpx.Response(200, json={"totalPages": 1, "products": []})
    )
    respx.get(f"{GOG_API_BASE}/products/{PRODUCT_ID}").mock(
        return_value=httpx.Response(200, json=PRODUCT_PAYLOAD)
    )

    response = auth_client.get(f"/api/integrations/gog/games/{game.id}/installers")

    assert response.status_code == 200
    body = response.json()
    assert body["gogProductId"] == PRODUCT_ID
    assert body["uploadedFiles"] == []
    [group] = body["groups"]
    assert group["title"] == "The Witcher 3"
    [installer] = group["installers"]
    assert installer["os"] == "windows"
    [file] = installer["files"]
    assert file["id"] == "en1installer0"
    assert file["size"] == 20
    assert file["downloadState"] == "not_downloaded"
    assert file["downloadedBytes"] == 0
    assert file["downloadError"] is None
    assert file["filename"] is None


@respx.mock
def test_a_dlc_installer_downloaded_from_the_base_game_shows_on_the_dlc_too(
    auth_client, db_session, test_user, tmp_path, monkeypatch
):
    """Downloads are looked up by GOG product, not by the game they were queued from:
    a DLC installer queued on the base game shows its state on the DLC's page too."""
    monkeypatch.setattr(gog_download_service, "UPLOADS_DIR", tmp_path / "uploads")
    game = _seed_matched_entry(db_session)
    platform = _seed_gog_platform(db_session)
    _seed_gog_library_item(db_session, game, platform)
    dlc = Game(
        igdb_id=245831,
        name="The Witcher 3: Hearts of Stone",
        slug="the-witcher-3-hearts-of-stone",
        category=GameCategory.EXPANSION,
        parent_game_id=game.id,
    )
    db_session.add(dlc)
    db_session.commit()
    dlc_product_id = 1640424747
    db_session.add(
        GogLibraryEntry(gog_product_id=dlc_product_id, gog_name="Hearts of Stone", game_id=dlc.id)
    )
    db_session.commit()
    _seed_gog_library_item(db_session, dlc, platform)
    _configure_gog(test_user, db_session)

    content = b"fake-dlc-installer"
    folder = tmp_path / "uploads" / "gog-installers" / str(dlc_product_id)
    folder.mkdir(parents=True)
    (folder / "setup_hearts_of_stone.exe").write_bytes(content)
    db_session.add(
        GogDownload(
            game_id=game.id,  # queued from the base game, for the DLC's product
            gog_product_id=dlc_product_id,
            installer_id="installer_windows_en",
            file_id="en1installer0",
            filename="setup_hearts_of_stone.exe",
            total_size=len(content),
            downloaded_bytes=len(content),
            status=GogDownloadStatus.COMPLETED,
        )
    )
    db_session.commit()

    dlc_payload = copy.deepcopy(PRODUCT_PAYLOAD)
    dlc_payload["id"] = dlc_product_id
    dlc_payload["title"] = "The Witcher 3: Hearts of Stone"
    respx.get(f"{GOG_AUTH_BASE}/token").mock(return_value=httpx.Response(200, json=TOKEN_PAYLOAD))
    respx.get(f"{GOG_EMBED_BASE}/account/getFilteredProducts").mock(
        return_value=httpx.Response(200, json={"totalPages": 1, "products": []})
    )
    respx.get(f"{GOG_API_BASE}/products/{dlc_product_id}").mock(
        return_value=httpx.Response(200, json=dlc_payload)
    )

    body = auth_client.get(f"/api/integrations/gog/games/{dlc.id}/installers").json()

    [group] = body["groups"]
    assert group["productId"] == dlc_product_id
    [file] = group["installers"][0]["files"]
    assert file["downloadState"] == "completed"
    assert file["filename"] == "setup_hearts_of_stone.exe"


@respx.mock
def test_download_gog_installer_queues_every_part(
    auth_client, db_session, tmp_path, monkeypatch, test_user
):
    """One Download to server queues the .exe and its .bin together, and the
    installers read names the finished file once the drainer writes it."""
    monkeypatch.setattr(gog_download_service, "UPLOADS_DIR", tmp_path / "uploads")
    game = _seed_matched_entry(db_session)
    platform = _seed_gog_platform(db_session)
    _seed_gog_library_item(db_session, game, platform)
    _configure_gog(test_user, db_session)
    payload = copy.deepcopy(PRODUCT_PAYLOAD)
    payload["downloads"]["installers"][0]["files"].append(
        {
            "id": "en1installer1",
            "size": 10,
            "downlink": f"{GOG_API_BASE}/products/{PRODUCT_ID}/downlink/installer/en1installer1",
        }
    )
    respx.get(f"{GOG_AUTH_BASE}/token").mock(return_value=httpx.Response(200, json=TOKEN_PAYLOAD))
    respx.get(f"{GOG_API_BASE}/products/{PRODUCT_ID}").mock(
        return_value=httpx.Response(200, json=payload)
    )
    respx.get(f"{GOG_API_BASE}/products/{PRODUCT_ID}/downlink/installer/en1installer0").mock(
        return_value=httpx.Response(200, json={"downlink": "https://cdn.gog.com/setup_witcher3.exe"})
    )
    respx.get("https://cdn.gog.com/setup_witcher3.exe").mock(
        return_value=httpx.Response(200, content=INSTALLER_BYTES)
    )
    respx.get(f"{GOG_API_BASE}/products/{PRODUCT_ID}/downlink/installer/en1installer1").mock(
        return_value=httpx.Response(200, json={"downlink": "https://cdn.gog.com/setup_witcher3-1.bin"})
    )
    respx.get("https://cdn.gog.com/setup_witcher3-1.bin").mock(
        return_value=httpx.Response(200, content=b"0123456789")
    )

    response = auth_client.post(
        f"/api/integrations/gog/games/{game.id}/installers/download",
        json={"productId": PRODUCT_ID, "installerId": "installer_windows_en"},
    )

    assert response.status_code == 200
    [group] = response.json()["groups"]
    [installer] = group["installers"]
    assert [file["id"] for file in installer["files"]] == ["en1installer0", "en1installer1"]
    assert {file["downloadState"] for file in installer["files"]} == {"queued"}

    # The drainer job runs on a background thread — poll until both parts finish.
    deadline = time.monotonic() + 20
    states = {}
    while time.monotonic() < deadline:
        [installer] = auth_client.get(f"/api/integrations/gog/games/{game.id}/installers").json()["groups"][0][
            "installers"
        ]
        states = {file["id"]: file for file in installer["files"]}
        if all(file["downloadState"] == "completed" for file in states.values()):
            break
        time.sleep(0.2)
    assert states["en1installer0"]["downloadState"] == "completed"
    assert states["en1installer0"]["filename"] == "setup_witcher3.exe"
    assert states["en1installer1"]["downloadState"] == "completed"
    assert states["en1installer1"]["filename"] == "setup_witcher3-1.bin"


@respx.mock
def test_download_unknown_gog_installer_is_404(auth_client, db_session, test_user):
    game = _seed_matched_entry(db_session)
    platform = _seed_gog_platform(db_session)
    _seed_gog_library_item(db_session, game, platform)
    _configure_gog(test_user, db_session)
    respx.get(f"{GOG_AUTH_BASE}/token").mock(return_value=httpx.Response(200, json=TOKEN_PAYLOAD))
    respx.get(f"{GOG_API_BASE}/products/{PRODUCT_ID}").mock(
        return_value=httpx.Response(200, json=PRODUCT_PAYLOAD)
    )

    response = auth_client.post(
        f"/api/integrations/gog/games/{game.id}/installers/download",
        json={"productId": PRODUCT_ID, "installerId": "installer_nope"},
    )

    assert response.status_code == 404


@respx.mock
def test_nas_download_flow_serves_the_file_to_the_device(
    client, auth_client, db_session, test_user, tmp_path, monkeypatch
):
    """Queue → drainer downloads to the NAS → installers read shows completed →
    tokenized link downloads the file to the device. The drainer writes into an
    isolated folder, never the real backend/uploads."""
    monkeypatch.setattr(gog_download_service, "UPLOADS_DIR", tmp_path / "uploads")
    game = _seed_matched_entry(db_session)
    platform = _seed_gog_platform(db_session)
    _seed_gog_library_item(db_session, game, platform)
    _configure_gog(test_user, db_session)
    respx.get(f"{GOG_AUTH_BASE}/token").mock(return_value=httpx.Response(200, json=TOKEN_PAYLOAD))
    respx.get(f"{GOG_API_BASE}/products/{PRODUCT_ID}").mock(
        return_value=httpx.Response(200, json=PRODUCT_PAYLOAD)
    )
    respx.get(f"{GOG_API_BASE}/products/{PRODUCT_ID}/downlink/installer/en1installer0").mock(
        return_value=httpx.Response(200, json={"downlink": "https://cdn.gog.com/setup_witcher3.exe"})
    )
    respx.get("https://cdn.gog.com/setup_witcher3.exe").mock(
        return_value=httpx.Response(200, content=INSTALLER_BYTES)
    )

    # The file link is a 404 until the download has finished.
    assert (
        auth_client.post(
            f"/api/integrations/gog/games/{game.id}/installers/en1installer0/file-link"
        ).status_code
        == 404
    )

    queued = auth_client.post(
        f"/api/integrations/gog/games/{game.id}/installers/queue",
        json={"installerId": "installer_windows_en", "fileId": "en1installer0"},
    )
    assert queued.status_code == 200
    assert queued.json()["status"] == "queued"
    assert queued.json()["totalSize"] == 20

    # The queue endpoint triggers the drainer job on a background thread (the same
    # shape as the restore job) — poll the installers read until it finishes.
    deadline = time.monotonic() + 20
    file_state = None
    while time.monotonic() < deadline:
        [file_state] = auth_client.get(f"/api/integrations/gog/games/{game.id}/installers").json()["groups"][0][
            "installers"
        ][0]["files"]
        if file_state["downloadState"] in ("completed", "failed"):
            break
        time.sleep(0.2)
    assert file_state is not None
    assert file_state["downloadState"] == "completed", file_state.get("downloadError")
    assert file_state["downloadedBytes"] == 20

    link = auth_client.post(
        f"/api/integrations/gog/games/{game.id}/installers/en1installer0/file-link"
    )
    assert link.status_code == 200
    url = link.json()["url"]
    assert url.startswith(
        f"/api/integrations/gog/games/{game.id}/installers/en1installer0/file/"
    )

    # A plain browser navigation (no Authorization header) streams the file.
    client.headers.pop("Authorization", None)
    downloaded = client.get(url)
    assert downloaded.status_code == 200
    assert downloaded.content == INSTALLER_BYTES
    assert "setup_witcher3.exe" in downloaded.headers["content-disposition"]

    # The on-disk file is exactly where the NAS route puts it.
    on_disk = tmp_path / "uploads" / "gog-installers" / str(PRODUCT_ID) / "setup_witcher3.exe"
    assert on_disk.read_bytes() == INSTALLER_BYTES


def _seed_completed_download(db_session, game):
    download = gog_download_service.create_or_reuse_download(
        db_session, game.id, PRODUCT_ID, "installer_windows_en", "en1installer0", len(INSTALLER_BYTES)
    )
    download.filename = "setup_witcher3.exe"
    db_session.commit()
    gog_download_service.set_status(db_session, download, "completed")
    gog_download_service.set_total_size(db_session, download, len(INSTALLER_BYTES))
    path = gog_download_service.download_file_path(download)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(INSTALLER_BYTES)
    return download, path


def test_delete_completed_gog_installer_removes_file_and_row(
    auth_client, db_session, tmp_path, monkeypatch
):
    monkeypatch.setattr(gog_download_service, "UPLOADS_DIR", tmp_path / "uploads")
    game = _seed_matched_entry(db_session)
    platform = _seed_gog_platform(db_session)
    _seed_gog_library_item(db_session, game, platform)
    download, path = _seed_completed_download(db_session, game)
    assert path.is_file()

    response = auth_client.delete(f"/api/integrations/gog/games/{game.id}/installers/en1installer0")

    assert response.status_code == 204
    assert not path.exists()
    db_session.expire_all()
    assert db_session.get(GogDownload, download.id) is None
    assert (
        auth_client.post(f"/api/integrations/gog/games/{game.id}/installers/en1installer0/file-link").status_code
        == 404
    )


def test_delete_queued_gog_installer_is_404(auth_client, db_session, tmp_path, monkeypatch):
    monkeypatch.setattr(gog_download_service, "UPLOADS_DIR", tmp_path / "uploads")
    game = _seed_matched_entry(db_session)
    platform = _seed_gog_platform(db_session)
    _seed_gog_library_item(db_session, game, platform)
    gog_download_service.create_or_reuse_download(
        db_session, game.id, PRODUCT_ID, "installer_windows_en", "en1installer0", 20
    )

    response = auth_client.delete(f"/api/integrations/gog/games/{game.id}/installers/en1installer0")

    assert response.status_code == 404


def test_uploads_mount_blocks_gog_installers(tmp_path):
    """The public /uploads mount must never serve an installer — the tokenized file
    route is the only way one leaves the NAS. Covers are still served."""
    static = UploadsStaticFiles(directory=str(tmp_path))

    with pytest.raises(StarletteHTTPException) as excinfo:
        static.get_path({"type": "http", "path": "/gog-installers/1207658695/setup_game.exe"})
    assert excinfo.value.status_code == 404

    with pytest.raises(StarletteHTTPException):
        static.get_path({"type": "http", "path": "/uploaded-installers/1/setup_game.exe"})

    with pytest.raises(StarletteHTTPException):
        static.get_path({"type": "http", "path": "/roms/game.nes"})
    assert static.get_path({"type": "http", "path": "/covers/game.jpg"}) == "covers/game.jpg"



# --- GOG wishlist routes ---------------------------------------------------------------


def test_get_gog_wishlist_entries_reports_new_for_a_matched_untracked_game(auth_client, db_session):
    _seed_matched_wishlist_entry(db_session)

    [entry] = auth_client.get("/api/integrations/gog/wishlist/entries").json()

    assert entry["status"] == "new"
    assert entry["gogProductId"] == PRODUCT_ID
    assert entry["gameName"] == "The Witcher 3"


def test_get_gog_wishlist_entries_reports_already_wishlisted_for_a_synced_game(auth_client, db_session):
    game = _seed_matched_wishlist_entry(db_session)
    platform = _seed_gog_platform(db_session)
    _seed_gog_wishlist_item(db_session, game, platform)

    [entry] = auth_client.get("/api/integrations/gog/wishlist/entries").json()

    assert entry["status"] == "already_wishlisted"


def test_get_gog_wishlist_entries_reports_no_match_for_an_unmatched_entry(auth_client, db_session):
    game = Game(igdb_id=233, name="The Witcher 3", slug="the-witcher-3", category=GameCategory.MAIN_GAME)
    db_session.add(game)
    db_session.commit()
    db_session.add(GogWishlistEntry(gog_product_id=PRODUCT_ID, gog_name="The Witcher 3", game_id=None))
    db_session.commit()

    [entry] = auth_client.get("/api/integrations/gog/wishlist/entries").json()

    assert entry["status"] == "no_match"
    assert entry["gameId"] is None


def test_sync_gog_wishlist_entries_creates_a_wishlist_library_item(auth_client, db_session):
    game = _seed_matched_wishlist_entry(db_session)

    response = auth_client.post("/api/integrations/gog/wishlist/sync", json={"gogProductIds": [PRODUCT_ID]})

    assert response.status_code == 200
    assert response.json() == {"synced": 1, "failed": 0, "failures": []}
    platforms = db_session.query(Platform).filter_by(slug="gog-galaxy").all()
    assert len(platforms) == 1
    item = (
        db_session.query(LibraryItem)
        .filter_by(game_id=game.id, platform_id=platforms[0].id)
        .one()
    )
    assert item.status == LibraryStatus.WISHLIST
    assert item.format == MediaFormat.DIGITAL
    assert item.digital_storefront == "GOG"


def test_sync_gog_wishlist_entry_also_syncs_its_dlc(auth_client, db_session):
    parent = _seed_matched_wishlist_entry(db_session, gog_product_id=111)
    dlc = Game(
        igdb_id=234,
        name="The Witcher 3: Hearts of Stone",
        slug="the-witcher-3-hearts-of-stone",
        category=GameCategory.DLC_ADDON,
        parent_game_id=parent.id,
    )
    db_session.add(dlc)
    db_session.commit()
    db_session.add(GogWishlistEntry(gog_product_id=222, gog_name="Hearts of Stone", game_id=dlc.id))
    db_session.commit()

    response = auth_client.post("/api/integrations/gog/wishlist/sync", json={"gogProductIds": [111]})

    assert response.status_code == 200
    # synced counts requested ids, like Steam's wishlist sync — the DLC comes
    # along inside the parent's sync but isn't counted separately.
    assert response.json() == {"synced": 1, "failed": 0, "failures": []}
    assert (
        db_session.query(LibraryItem)
        .filter_by(game_id=parent.id, status=LibraryStatus.WISHLIST)
        .count()
        == 1
    )
    assert (
        db_session.query(LibraryItem)
        .filter_by(game_id=dlc.id, status=LibraryStatus.WISHLIST)
        .count()
        == 1
    )


def test_syncing_an_owned_entry_converts_its_wishlist_copy(auth_client, db_session):
    # Flip-to-owned: the game was wishlisted (and wishlist-synced), then bought.
    # Syncing the owned entry turns the wishlist copy for the GOG platform into
    # the owned one — same row, details kept, a recorded acquired date kept —
    # and removes the stale wishlist entry, so the game doesn't live in both
    # lists and nothing recorded on the wishlist copy is lost.
    game = _seed_matched_entry(db_session)
    platform = _seed_gog_platform(db_session)
    wishlist_item = LibraryItem(
        game_id=game.id,
        platform_id=platform.id,
        status=LibraryStatus.WISHLIST,
        format=MediaFormat.DIGITAL,
        digital_storefront="GOG",
        price=29.99,
        notes="Complete Edition only",
        acquired_at=date(2025, 3, 4),
    )
    db_session.add(wishlist_item)
    db_session.add(GogWishlistEntry(gog_product_id=PRODUCT_ID, gog_name="The Witcher 3", game_id=game.id))
    db_session.commit()
    wishlist_item_id = wishlist_item.id

    response = auth_client.post("/api/integrations/gog/sync", json={"gogProductIds": [PRODUCT_ID]})

    assert response.status_code == 200
    assert response.json() == {"synced": 1, "failed": 0, "failures": []}
    items = db_session.query(LibraryItem).filter_by(game_id=game.id).all()
    assert len(items) == 1
    [item] = items
    assert item.id == wishlist_item_id
    assert item.status == LibraryStatus.OWNED
    assert item.price == 29.99
    assert item.notes == "Complete Edition only"
    assert item.acquired_at == date(2025, 3, 4)
    assert db_session.query(GogWishlistEntry).filter_by(gog_product_id=PRODUCT_ID).count() == 0


def test_syncing_an_owned_gog_entry_leaves_a_wishlist_copy_on_another_platform(auth_client, db_session):
    # A wishlist copy for the same game on a DIFFERENT platform is not the copy
    # GOG bought — it stays wishlisted, and GOG Sync adds its own fresh owned
    # copy on the GOG platform, stamped acquired today.
    game = _seed_matched_entry(db_session)
    gog_platform = _seed_gog_platform(db_session)
    other_platform = Platform(name="PlayStation 5", slug="ps5")
    db_session.add(other_platform)
    db_session.commit()
    wishlist_item = LibraryItem(
        game_id=game.id,
        platform_id=other_platform.id,
        status=LibraryStatus.WISHLIST,
        format=MediaFormat.DIGITAL,
        digital_storefront="GOG",
        notes="For the PS5 wishlist",
    )
    db_session.add(wishlist_item)
    db_session.commit()
    wishlist_item_id = wishlist_item.id

    response = auth_client.post("/api/integrations/gog/sync", json={"gogProductIds": [PRODUCT_ID]})

    assert response.status_code == 200
    items = db_session.query(LibraryItem).filter_by(game_id=game.id).all()
    assert len(items) == 2
    survivor = db_session.get(LibraryItem, wishlist_item_id)
    assert survivor.status == LibraryStatus.WISHLIST
    assert survivor.platform_id == other_platform.id
    owned = next(item for item in items if item.status == LibraryStatus.OWNED)
    assert owned.platform_id == gog_platform.id
    assert owned.digital_storefront == "GOG"
    assert owned.acquired_at == date.today()


def test_ignore_and_unignore_gog_wishlist_entry(auth_client, db_session):
    _seed_matched_wishlist_entry(db_session)

    ignored = auth_client.post(f"/api/integrations/gog/wishlist/{PRODUCT_ID}/ignore").json()
    assert ignored["status"] == "ignored"

    restored = auth_client.post(f"/api/integrations/gog/wishlist/{PRODUCT_ID}/unignore").json()
    assert restored["status"] == "new"


def test_bulk_ignore_gog_wishlist_entries(auth_client, db_session):
    # Guards the route-ordering trap: "/gog/wishlist/ignore" must reach the bulk
    # wishlist route, not the "/gog/{gog_product_id}/ignore" route (which would
    # 422 on "wishlist").
    _seed_matched_wishlist_entry(db_session)

    response = auth_client.post("/api/integrations/gog/wishlist/ignore", json={"gogProductIds": [PRODUCT_ID]})

    assert response.status_code == 200
    assert response.json() == {"ignored": 1, "failed": 0, "failures": []}
    [entry] = auth_client.get("/api/integrations/gog/wishlist/entries").json()
    assert entry["status"] == "ignored"


def test_relink_gog_wishlist_entry_onto_a_game_linked_elsewhere_conflicts(auth_client, db_session):
    game_a = _seed_matched_wishlist_entry(db_session, gog_product_id=PRODUCT_ID)
    game_b = Game(igdb_id=245, name="Cyberpunk 2077", slug="cyberpunk-2077", category=GameCategory.MAIN_GAME)
    db_session.add(game_b)
    db_session.commit()
    db_session.add(GogWishlistEntry(gog_product_id=1207658885, gog_name="Cyberpunk 2077", game_id=game_b.id))
    db_session.commit()

    response = auth_client.post(
        f"/api/integrations/gog/wishlist/{PRODUCT_ID}/relink", json={"gameId": game_b.id}
    )

    assert response.status_code == 409
    assert game_a.id != game_b.id


def test_unlink_gog_wishlist_entry_clears_the_match(auth_client, db_session):
    _seed_matched_wishlist_entry(db_session)

    unlinked = auth_client.post(f"/api/integrations/gog/wishlist/{PRODUCT_ID}/unlink").json()

    assert unlinked["status"] == "no_match"
    assert unlinked["gameId"] is None
