"""Full database reset: removes every game (library items, catalog entries, and all
attached data) and clears the sync-tool caches so Playnite/Steam/GOG/Epic/CSV can
reimport from scratch. User account, settings, and connection configs are left
untouched."""

from sqlalchemy import delete, select, update
from sqlalchemy.orm import Session

from app.models.catalog import (
    Artwork,
    Game,
    GameAlternativeName,
    GameCollection,
    GameCompany,
    GameFranchise,
    GameGenre,
    GamePlatform,
    GameVideo,
    ReleaseDate,
    Screenshot,
)
from app.models.epic import EpicLibraryEntry
from app.models.gog import GogDownload, GogLibraryEntry, GogWishlistEntry
from app.models.ignored_duplicate import IgnoredDuplicateGroup
from app.models.itad import ItadPriceCache
from app.models.library import (
    GameGuide,
    GameProgress,
    GameTag,
    LibraryItem,
    Note,
    PlaySession,
    RomFile,
    RomSaveState,
)
from app.models.nintendo import NintendoPriceCache
from app.models.platprices import PlatPricesCache
from app.models.playnite import PlayniteLibraryEntry
from app.models.steam import SteamLibraryEntry, SteamWishlistEntry
from app.models.toys_to_life import ToysToLifeCopy, ToysToLifeItem, ToysToLifeNote, ToysToLifeTag
from app.repositories import game_repository
from app.services import gog_download_service, guide_service, rom_service, upload_service


def reset_database(db: Session) -> dict[str, int]:
    """Delete every game and its attached data, plus all sync-tool caches.

    Returns counts of deleted games and library items for the response."""
    game_ids = list(db.scalars(select(Game.id)))
    # Uploaded covers, screenshots and artwork are files on disk, not rows — collect their
    # addresses before the rows are deleted, then remove the files after commit.
    images = game_repository.image_urls(db, game_ids)
    item_ids = list(db.scalars(select(LibraryItem.id).where(LibraryItem.game_id.in_(game_ids)))) if game_ids else []

    # Collect ROM filenames so the caller can remove them from disk after commit.
    rom_filenames: list[str] = []
    if item_ids:
        rom_ids = select(RomFile.id).where(RomFile.library_item_id.in_(item_ids))
        for stored, sram in db.execute(
            select(RomFile.stored_filename, RomFile.sram_stored_filename).where(RomFile.id.in_(rom_ids))
        ):
            rom_filenames.extend(f for f in (stored, sram) if f)
        for stored, screenshot in db.execute(
            select(RomSaveState.stored_filename, RomSaveState.screenshot_filename).where(
                RomSaveState.rom_file_id.in_(rom_ids)
            )
        ):
            rom_filenames.extend(f for f in (stored, screenshot) if f)
        db.execute(delete(RomSaveState).where(RomSaveState.rom_file_id.in_(rom_ids)))
        db.execute(delete(RomFile).where(RomFile.library_item_id.in_(item_ids)))

    # GOG downloads and the per-game price caches carry a non-nullable game_id,
    # so they go before the games — unlike the store-entry caches below, whose
    # game_id is nullable and which are cleared after. The download queue is
    # transient: a full reset wipes it, rows and files alike.
    db.execute(delete(GogDownload))
    db.execute(delete(ItadPriceCache))
    db.execute(delete(PlatPricesCache))
    db.execute(delete(NintendoPriceCache))

    if game_ids:
        db.execute(delete(LibraryItem).where(LibraryItem.game_id.in_(game_ids)))
        db.execute(delete(GameProgress).where(GameProgress.game_id.in_(game_ids)))
        db.execute(delete(PlaySession).where(PlaySession.game_id.in_(game_ids)))
        db.execute(delete(Note).where(Note.game_id.in_(game_ids)))
        db.execute(delete(GameGuide).where(GameGuide.game_id.in_(game_ids)))
        db.execute(delete(GameTag).where(GameTag.game_id.in_(game_ids)))
        db.execute(delete(GameGenre).where(GameGenre.game_id.in_(game_ids)))
        db.execute(delete(GamePlatform).where(GamePlatform.game_id.in_(game_ids)))
        db.execute(delete(GameCompany).where(GameCompany.game_id.in_(game_ids)))
        db.execute(delete(GameFranchise).where(GameFranchise.game_id.in_(game_ids)))
        db.execute(delete(GameCollection).where(GameCollection.game_id.in_(game_ids)))
        db.execute(delete(Screenshot).where(Screenshot.game_id.in_(game_ids)))
        db.execute(delete(Artwork).where(Artwork.game_id.in_(game_ids)))
        db.execute(delete(GameVideo).where(GameVideo.game_id.in_(game_ids)))
        db.execute(delete(ReleaseDate).where(ReleaseDate.game_id.in_(game_ids)))
        db.execute(delete(GameAlternativeName).where(GameAlternativeName.game_id.in_(game_ids)))
        db.execute(delete(Game).where(Game.id.in_(game_ids)))

    # Toys-to-Life state goes too — the packs themselves are seeded reference data and
    # stay, but every copy, note, tag link and rating on them is yours and is wiped.
    db.execute(delete(ToysToLifeCopy))
    db.execute(delete(ToysToLifeNote))
    db.execute(delete(ToysToLifeTag))
    db.execute(update(ToysToLifeItem).values(user_rating=None))

    # Reset the sync tools: clear their scan/match caches so a fresh import works.
    # Dismissed duplicate groups go too — a full reset means previously-dismissed
    # duplicates reappear on the next scan, by design, not by accident.
    db.execute(delete(IgnoredDuplicateGroup))
    db.execute(delete(PlayniteLibraryEntry))
    db.execute(delete(SteamLibraryEntry))
    db.execute(delete(SteamWishlistEntry))
    db.execute(delete(EpicLibraryEntry))
    db.execute(delete(GogLibraryEntry))
    db.execute(delete(GogWishlistEntry))

    db.commit()
    rom_service.delete_files(rom_filenames)
    # Every guide row is gone, so nothing in the folder is still wanted.
    guide_service.clear_folder()
    # Same for the GOG installers: every download row is gone, so nothing in
    # either installer folder is still wanted either.
    gog_download_service.clear_installer_folders()
    for url in images:
        upload_service.delete_if_local_upload(url)

    return {"games_deleted": len(game_ids), "library_items_deleted": len(item_ids)}
