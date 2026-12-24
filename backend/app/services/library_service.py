import logging
import uuid
from datetime import date
from typing import Any

from sqlalchemy.orm import Session

from app.models.catalog import Game, Platform, Region
from app.models.library import LibraryItem, LibraryStatus, MediaFormat
from app.repositories import game_repository, library_item_repository
from app.schemas.whereabouts import drop_null_whereabouts
from app.services import itad_service, nintendo_service, platprices_service, rom_service
from app.services.exceptions import NotFoundError

logger = logging.getLogger(__name__)


def list_library_items(db: Session, game_id: int, status: LibraryStatus | None = None) -> list[LibraryItem]:
    _require_game(db, game_id)
    return library_item_repository.list_library_items(db, game_id, status=status)


def list_tracked_items(db: Session) -> list[LibraryItem]:
    return library_item_repository.list_tracked_items(db)


def list_untracked_items(db: Session) -> list[LibraryItem]:
    """Wishlisted, not-currently-tracked items that a sale provider can actually
    track — the Sale - Ignored page's Untracked tab. The eligibility filter is
    the union of the three providers' rules (digital + eligible platform slug),
    so every row the tab offers a Track button for can really be tracked."""
    return [
        item
        for item in library_item_repository.list_untracked_items(db)
        if itad_service.is_library_item_itad_eligible(item)
        or platprices_service.is_library_item_platprices_eligible(item)
        or nintendo_service.is_library_item_nintendo_eligible(item)
    ]


def _library_item_to_dict(item: LibraryItem, game: Game) -> dict:
    """One row of the Games List page table (one row per library copy)."""
    platform_name = item.platform.name if item.platform else None
    if item.format:
        format_value = item.format.value if hasattr(item.format, "value") else str(item.format)
    else:
        format_value = None
    return {
        "id": item.id,
        "game_id": game.id,
        "game_name": game.name or "Unknown",
        "game_uuid": game.uuid or "",
        "status": item.status.value,
        "platform_name": platform_name,
        "edition": item.edition,
        "format": format_value,
        "first_release_date": None,
        "date_added": None,
        "tag_names": [],
        "notes": item.notes,
        "acquired_at": item.acquired_at,
        "digital_storefront": item.digital_storefront,
        "hide_from_public": game.hide_from_public,
    }


def list_all_library_items(db: Session) -> list[dict]:
    """All library items with game name, platform name, edition, and format.
    Returns dicts for the Games List page table (one row per library copy)."""
    from sqlalchemy.orm import joinedload

    # Eager-load platform to avoid N+1 queries; join game for name ordering
    rows = (
        db.query(LibraryItem, Game)
        .options(joinedload(LibraryItem.platform))
        .join(Game, LibraryItem.game_id == Game.id)
        .order_by(Game.name.asc())
        .all()
    )

    result = []
    for item, game in rows:
        try:
            result.append(_library_item_to_dict(item, game))
        except Exception:
            # The query itself is outside the try — only per-row serialization
            # is guarded, so one broken row must never silently vanish: log it
            # with both ids and keep the rest of the table.
            logger.exception(
                "Skipping library item %s (game %s): failed to serialize row",
                item.id,
                game.id,
            )
            continue
    return result


def list_distinct_storefronts(db: Session) -> list[str]:
    return library_item_repository.list_distinct_storefronts(db)


def list_copy_values(db: Session) -> dict[str, list[str]]:
    return {
        "purchased_from": library_item_repository.list_distinct_copy_values(db, LibraryItem.purchased_from),
        "locations": library_item_repository.list_distinct_copy_values(db, LibraryItem.location),
        "whereabouts_to": library_item_repository.list_whereabouts_names(db),
    }


def add_library_item(db: Session, game_id: int, **fields: Any) -> LibraryItem:
    _require_game(db, game_id)
    item = library_item_repository.create_library_item(db, game_id=game_id, **fields)
    db.commit()
    db.refresh(item)
    return item


def own_store_copy(db: Session, game_id: int, platform_id: int, storefront: str) -> LibraryItem:
    """A game a store sync (Steam, GOG) found bought. Its wishlist copy for the same
    platform and store becomes the owned one, keeping its price, notes and other
    details, so buying a wishlisted game doesn't lose what was recorded on the
    wishlist copy or leave the game listed twice; without a matching wishlist copy,
    a fresh owned copy is added, stamped acquired today. A wishlist copy with no
    platform set counts as a match too, and gets this platform. Wishlist copies for
    other platforms or stores are not touched."""
    wished = [
        item
        for item in library_item_repository.list_library_items(db, game_id, status=LibraryStatus.WISHLIST)
        if item.format == MediaFormat.DIGITAL
        and item.digital_storefront == storefront
        and item.platform_id in (platform_id, None)
    ]
    if wished:
        # An exact platform match wins over a platform-less copy; among equals the
        # first listed (earliest created) converts and the rest stay wishlisted.
        # The flip goes through update_library_item, so a blank acquired date is
        # stamped today and a recorded one is kept, exactly like a manual flip.
        item = min(wished, key=lambda copy: copy.platform_id is None)
        return update_library_item(db, item.id, status=LibraryStatus.OWNED, platform_id=platform_id)
    return add_library_item(
        db,
        game_id,
        platform_id=platform_id,
        status=LibraryStatus.OWNED,
        format=MediaFormat.DIGITAL,
        digital_storefront=storefront,
        acquired_at=date.today(),
    )


def _update_library_item(db: Session, item_id: int, **fields: Any) -> tuple[LibraryItem, list[str]]:
    """Core of update_library_item without committing: applies the update and
    detaches ROMs the copy can no longer hold, returning the item and the
    orphaned filenames for the caller to delete from disk once its own
    transaction commits. Bulk callers use this so a whole batch commits once."""
    item = _require_library_item(db, item_id)
    # The case type can't be unset, only changed; an explicit null leaves it as it is.
    if "case_type" in fields and fields["case_type"] is None:
        del fields["case_type"]
    drop_null_whereabouts(fields)
    was_wishlist = item.status == LibraryStatus.WISHLIST
    item = library_item_repository.update_library_item(db, item, **fields)
    # A wishlist copy that becomes owned gets an acquired date — today, unless
    # the update already set one (the edit dialog lets you pick a date when
    # flipping). Editing an already-owned copy never invents a date.
    if was_wishlist and item.status == LibraryStatus.OWNED and item.acquired_at is None:
        item.acquired_at = date.today()
    # A copy that's no longer an owned ROM/Abandonware/ISO copy can't hold a ROM — the
    # frontend warns before saving a change like this (LibraryItemDialog/GameLibrarySection).
    orphaned_files: list[str] = []
    if not rom_service.can_hold_rom(item.status, item.format):
        orphaned_files = rom_service.detach_roms(db, item)
    return item, orphaned_files


def update_library_item(db: Session, item_id: int, **fields: Any) -> LibraryItem:
    item, orphaned_files = _update_library_item(db, item_id, **fields)
    db.commit()
    rom_service.delete_files(orphaned_files)
    db.refresh(item)
    return item


# Fields the List page's bulk edit may set on many items at once — exactly one
# field per call, applied through update_library_item so its invariants (ROM
# detach when a copy stops being ROM-capable, etc.) hold for bulk edits too.
BULK_UPDATE_FIELDS = ("format", "platform", "region", "status", "edition", "notes", "digital_storefront", "acquired_at")


def bulk_update_library_items(
    db: Session, item_ids: list[int], field: str, value: Any
) -> int:
    """Set one field on many library items; returns how many were updated.

    Every id (and the platform/region target, when relevant) is validated
    BEFORE anything is written, and the whole batch commits once at the end —
    so a bad id fails the whole call, and a write failure mid-loop leaves
    nothing applied (the uncommitted work is discarded with the session),
    instead of leaving a half-applied bulk edit behind.
    """
    if field == "format":
        fields: dict[str, Any] = {"format": value}
    elif field == "platform":
        if db.get(Platform, value) is None:
            raise NotFoundError(f"Platform {value} not found")
        fields = {"platform_id": value}
    elif field == "region":
        if db.get(Region, value) is None:
            raise NotFoundError(f"Region {value} not found")
        fields = {"region_id": value}
    elif field == "status":
        fields = {"status": value}
    elif field in ("edition", "notes", "digital_storefront"):
        text = str(value).strip() if value is not None else None
        fields = {field: text or None}
    elif field == "acquired_at":
        # The route already parsed the YYYY-MM-DD string (or None to clear).
        fields = {"acquired_at": value}
    elif field == "game":
        # Moving copies to another game doesn't fit the set-a-column loop below
        # (it reassigns game_id), and an item already in the target game is a
        # no-op, not an error — so a bulk move over a mixed selection still moves
        # everything that needs moving. Targets and ids are still validated
        # before anything is written, like every other field.
        _require_game(db, value)
        unique_ids = list(dict.fromkeys(item_ids))
        items = [_require_library_item(db, item_id) for item_id in unique_ids]
        moved = 0
        for item in items:
            if item.game_id != value:
                _move_library_item(db, item.id, value)
                moved += 1
        db.commit()
        return moved
    else:  # pragma: no cover - the route's Literal type already restricts this
        raise ValueError(f"Unsupported bulk-update field: {field}")

    unique_ids = list(dict.fromkeys(item_ids))
    for item_id in unique_ids:
        _require_library_item(db, item_id)
    orphaned_files: list[str] = []
    for item_id in unique_ids:
        _item, files = _update_library_item(db, item_id, **fields)
        orphaned_files.extend(files)
    db.commit()
    rom_service.delete_files(orphaned_files)
    return len(unique_ids)


def sync_acquired_dates_from_game_added(db: Session) -> int:
    """Overwrite every owned copy's acquired date with its parent game's
    Date Added (game.created_at).

    A backfill for libraries that predate acquired dates: the game's added
    date is the best-known date a copy was acquired. Wishlist copies are
    untouched — a copy that was never acquired has no acquired date.
    """
    rows = (
        db.query(LibraryItem, Game.created_at)
        .join(Game, LibraryItem.game_id == Game.id)
        .filter(LibraryItem.status == LibraryStatus.OWNED)
        .all()
    )
    updated = 0
    for item, created_at in rows:
        if created_at is None:
            continue
        item.acquired_at = created_at.date()
        updated += 1
    db.commit()
    return updated


def bulk_delete_library_items(db: Session, item_ids: list[int]) -> int:
    """Delete many library items at once; returns how many were deleted.

    Every id is validated BEFORE anything is deleted, and the whole batch
    commits once at the end — so a bad id fails the whole call, and a write
    failure mid-loop leaves nothing deleted (the uncommitted work is discarded
    with the session), instead of leaving a half-deleted selection behind.
    Each item goes through the same detach path as a single delete, so ROM
    files are detached and removed exactly as for a single delete — the disk
    cleanup runs only after the final commit.
    """
    unique_ids = list(dict.fromkeys(item_ids))
    for item_id in unique_ids:
        _require_library_item(db, item_id)
    orphaned_files: list[str] = []
    for item_id in unique_ids:
        orphaned_files.extend(_delete_library_item(db, item_id))
    db.commit()
    rom_service.delete_files(orphaned_files)
    return len(unique_ids)


def _delete_library_item(db: Session, item_id: int) -> list[str]:
    """Core of delete_library_item without committing: detaches ROMs and deletes
    the row, returning the orphaned filenames for the caller to delete from
    disk once its own transaction commits."""
    item = _require_library_item(db, item_id)
    orphaned_files = rom_service.detach_roms(db, item)
    library_item_repository.delete_library_item(db, item)
    return orphaned_files


def delete_library_item(db: Session, item_id: int) -> None:
    orphaned_files = _delete_library_item(db, item_id)
    db.commit()
    rom_service.delete_files(orphaned_files)


def _move_library_item(db: Session, item_id: int, target_game_id: int) -> LibraryItem:
    """Core of move_library_item without committing, for bulk callers."""
    item = _require_library_item(db, item_id)
    _require_game(db, target_game_id)
    if item.game_id == target_game_id:
        raise ValueError("Item is already in the target game")
    item.game_id = target_game_id
    db.flush()
    return item


def move_library_item(db: Session, item_id: int, target_game_id: int) -> LibraryItem:
    """Move a library item to a different game."""
    item = _move_library_item(db, item_id, target_game_id)
    db.commit()
    db.refresh(item)
    return item


def split_library_item_to_new_game(db: Session, item_id: int, new_game_name: str) -> tuple[Any, LibraryItem]:
    """Create a new manual game and move the library item to it.

    Returns (new_game, moved_item).
    """
    from app.models.catalog import Game

    item = _require_library_item(db, item_id)
    if not new_game_name.strip():
        raise ValueError("New game name is required")

    # Create a minimal new game entry. The slug column is unique, so a bare
    # name-slug collides with any same-named game (and would fail the commit);
    # suffix it with the game's own uuid — the {name-slug}-{uuid} shape manual
    # games already use as identifiers — so a split can never collide. The uuid
    # is generated up front so the suffixed slug is what gets inserted, never
    # the bare slug.
    base_slug = new_game_name.strip().lower().replace(" ", "-")
    new_uuid = str(uuid.uuid4())
    new_game = Game(
        name=new_game_name.strip(),
        slug=f"{base_slug[:475]}-{new_uuid}",
        uuid=new_uuid,
    )
    db.add(new_game)
    db.flush()  # Get the ID
    
    # Move the item to the new game
    item.game_id = new_game.id
    db.commit()
    db.refresh(item)
    db.refresh(new_game)
    return new_game, item

def _require_game(db: Session, game_id: int) -> None:
    if game_repository.get_game(db, game_id) is None:
        raise NotFoundError(f"Game {game_id} not found")


def _require_library_item(db: Session, item_id: int) -> LibraryItem:
    item = library_item_repository.get_library_item(db, item_id)
    if item is None:
        raise NotFoundError(f"Library item {item_id} not found")
    return item
