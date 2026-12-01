"""Per-store import reset: wipe one store's sync-entry cache so its next import
starts from scratch and re-fetches everything. Only the *LibraryEntry rows are
deleted — the user's library games (Game / LibraryItem rows) are never touched.
Steam's reset also deletes SteamWishlistEntry rows: the wishlist is part of the
Steam import, so leaving it behind would not be a fresh import."""

from sqlalchemy import delete
from sqlalchemy.orm import Session

from app.models.epic import EpicLibraryEntry
from app.models.gog import GogLibraryEntry
from app.models.steam import SteamLibraryEntry, SteamWishlistEntry


def reset_steam_import(db: Session) -> dict[str, int]:
    """Delete all Steam library + wishlist entries. Returns {"cleared": <total>}."""
    library = db.execute(delete(SteamLibraryEntry)).rowcount
    wishlist = db.execute(delete(SteamWishlistEntry)).rowcount
    db.commit()
    return {"cleared": library + wishlist}


def reset_gog_import(db: Session) -> dict[str, int]:
    """Delete all GOG library entries. Returns {"cleared": <count>}."""
    result = db.execute(delete(GogLibraryEntry))
    db.commit()
    return {"cleared": result.rowcount}


def reset_epic_import(db: Session) -> dict[str, int]:
    """Delete all Epic library entries. Returns {"cleared": <count>}."""
    result = db.execute(delete(EpicLibraryEntry))
    db.commit()
    return {"cleared": result.rowcount}
