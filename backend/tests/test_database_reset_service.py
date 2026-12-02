from sqlalchemy import select

from app.models.catalog import Game, GameCategory
from app.models.gog import GogDownload, GogDownloadStatus, GogLibraryEntry, GogWishlistEntry
from app.models.ignored_duplicate import IgnoredDuplicateGroup
from app.models.itad import ItadPriceCache
from app.models.library import LibraryItem, LibraryStatus, MediaFormat
from app.models.nintendo import NintendoPriceCache
from app.models.platprices import PlatPricesCache
from app.models.playnite import PlayniteLibraryEntry
from app.models.steam import SteamLibraryEntry
from app.repositories import playnite_repository
from app.services import database_reset_service, gog_download_service


def _seed(db_session):
    game = Game(name="Hollow Knight", category=GameCategory.MAIN_GAME)
    db_session.add(game)
    db_session.flush()
    db_session.add(
        LibraryItem(
            game_id=game.id,
            status=LibraryStatus.OWNED,
            format=MediaFormat.DIGITAL,
        )
    )
    playnite_repository.upsert_entry(db_session, "abc-123", "Hollow Knight", "PC", 120, None)
    db_session.add(SteamLibraryEntry(steam_app_id=12345, steam_name="Hollow Knight"))
    db_session.commit()
    return game


def test_reset_deletes_games_and_sync_caches(db_session):
    game = _seed(db_session)
    # A dismissed duplicate group for the same game — a full reset clears the
    # dismissal too, so the duplicate reappears on the next scan by design.
    db_session.add(IgnoredDuplicateGroup(game_id=game.id, status=LibraryStatus.OWNED))
    db_session.commit()

    result = database_reset_service.reset_database(db_session)

    assert result["games_deleted"] == 1
    assert result["library_items_deleted"] == 1
    assert db_session.scalars(select(Game)).all() == []
    assert db_session.scalars(select(LibraryItem)).all() == []
    assert db_session.scalars(select(PlayniteLibraryEntry)).all() == []
    assert db_session.scalars(select(SteamLibraryEntry)).all() == []
    assert db_session.scalars(select(IgnoredDuplicateGroup)).all() == []


def test_reset_empty_database_is_noop(db_session):
    result = database_reset_service.reset_database(db_session)

    assert result == {"games_deleted": 0, "library_items_deleted": 0}


def test_reset_deletes_gog_entries_downloads_files_and_price_caches(db_session, tmp_path, monkeypatch):
    # Installer files must never land in the real backend/uploads directory during tests.
    uploads_dir = tmp_path / "uploads"
    monkeypatch.setattr(gog_download_service, "UPLOADS_DIR", uploads_dir)
    game = _seed(db_session)

    db_session.add(GogLibraryEntry(gog_product_id=1207658695, gog_name="Hollow Knight", game_id=game.id))
    db_session.add(GogWishlistEntry(gog_product_id=1207658885, gog_name="Hollow Knight 2", game_id=None))
    db_session.add(ItadPriceCache(game_id=game.id, itad_game_id="123"))
    db_session.add(PlatPricesCache(game_id=game.id, ppid="456"))
    db_session.add(NintendoPriceCache(game_id=game.id, nsuid="789"))
    # A completed GOG download with its installer on disk, a user-uploaded
    # installer for a DRM-Free copy, an in-flight .part file, and an orphaned
    # file with no row at all — the reset must leave none of them behind.
    installer_dir = uploads_dir / "gog-installers" / "1207658695"
    installer_dir.mkdir(parents=True)
    installer = installer_dir / "setup_hollow_knight_1.5_(64bit)_(12345).exe"
    installer.write_bytes(b"fake-installer")
    (installer_dir / "setup_hollow_knight_2.0_(64bit)_(99999).exe.part").write_bytes(b"partial")
    db_session.add(
        GogDownload(
            game_id=game.id,
            gog_product_id=1207658695,
            installer_id="en1installer0",
            file_id="en1installer0",
            filename=installer.name,
            total_size=len(b"fake-installer"),
            downloaded_bytes=len(b"fake-installer"),
            status=GogDownloadStatus.COMPLETED,
        )
    )
    upload_dir = uploads_dir / "uploaded-installers" / str(game.id)
    upload_dir.mkdir(parents=True)
    uploaded = upload_dir / "setup_drmfree_game.bin"
    uploaded.write_bytes(b"fake-upload")
    (uploads_dir / "gog-installers" / "orphan.bin").write_bytes(b"no-row")
    db_session.add(
        GogDownload(
            game_id=game.id,
            gog_product_id=None,
            installer_id="manual",
            file_id="upload-1",
            filename=uploaded.name,
            total_size=len(b"fake-upload"),
            downloaded_bytes=len(b"fake-upload"),
            status=GogDownloadStatus.COMPLETED,
        )
    )
    db_session.commit()

    result = database_reset_service.reset_database(db_session)

    assert result["games_deleted"] == 1
    assert db_session.scalars(select(GogLibraryEntry)).all() == []
    assert db_session.scalars(select(GogWishlistEntry)).all() == []
    assert db_session.scalars(select(GogDownload)).all() == []
    assert db_session.scalars(select(ItadPriceCache)).all() == []
    assert db_session.scalars(select(PlatPricesCache)).all() == []
    assert db_session.scalars(select(NintendoPriceCache)).all() == []
    assert not installer.exists()
    assert not uploaded.exists()
    # Nothing but (empty) directories left under the installer folders.
    assert [p for p in uploads_dir.rglob("*") if p.is_file()] == []
