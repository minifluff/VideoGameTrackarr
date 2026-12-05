from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload, selectinload

from app.models.catalog import Game
from app.models.hardware import UserAccessory, UserDevice
from app.models.library import LibraryItem, LibraryStatus, RomFile


def list_distinct_storefronts(db: Session) -> list[str]:
    """Every distinct digital_storefront value actually in use — powers the Games list's
    Storefront filter. digital_storefront is free text (see LibraryItemDialog.tsx's freeSolo
    Autocomplete), not a fixed enum, so this reflects real data rather than a hardcoded list
    that could miss a custom value a user typed in."""
    stmt = (
        select(LibraryItem.digital_storefront)
        .distinct()
        .where(LibraryItem.digital_storefront.is_not(None))
        .order_by(LibraryItem.digital_storefront)
    )
    return list(db.scalars(stmt))


def list_distinct_copy_values(db: Session, column: Any) -> list[str]:
    """Every distinct value of a free-text copy field (purchased_from, location) on *owned*
    copies, sorted — the Games list's filter options and the copy form's suggestions. Owned
    only, like the filters: the fields are owned-only in the form."""
    stmt = (
        select(column)
        .distinct()
        .where(column.is_not(None), LibraryItem.status == LibraryStatus.OWNED)
        .order_by(column)
    )
    return list(db.scalars(stmt))


def list_whereabouts_names(db: Session) -> list[str]:
    """Every person or store a game copy, device or accessory was loaned, sold or traded to,
    sorted: the To box's suggestions, shared across games and hardware."""
    columns = (LibraryItem.whereabouts_to, UserDevice.whereabouts_to, UserAccessory.whereabouts_to)
    names = {name for column in columns for name in db.scalars(select(column).distinct().where(column.is_not(None)))}
    return sorted(names, key=str.casefold)


def list_all_library_items(db: Session) -> list[LibraryItem]:
    """Every library item across every game, for CSV export — not scoped to one game
    like list_library_items below."""
    stmt = (
        select(LibraryItem)
        .options(joinedload(LibraryItem.game), joinedload(LibraryItem.platform), joinedload(LibraryItem.region))
        .join(Game, Game.id == LibraryItem.game_id)
        .order_by(Game.name)
    )
    return list(db.scalars(stmt))


def list_tracked_items(db: Session) -> list[LibraryItem]:
    """Every wishlisted, track_for_sales-opted-in library item across every game/addon, for
    the Settings -> Sale - Tracked management page — same join/order shape as
    list_all_library_items above, just scoped down."""
    stmt = (
        select(LibraryItem)
        .options(joinedload(LibraryItem.game), joinedload(LibraryItem.platform))
        .join(Game, Game.id == LibraryItem.game_id)
        .where(LibraryItem.status == LibraryStatus.WISHLIST, LibraryItem.track_for_sales.is_(True))
        .order_by(Game.name)
    )
    return list(db.scalars(stmt))


def list_untracked_items(db: Session) -> list[LibraryItem]:
    """Every wishlisted library item with track_for_sales off — the raw pool for the
    Sale - Ignored page's Untracked tab. The service layer filters this down to
    items a sale provider can actually track (digital + eligible platform), so the
    tab only ever offers a Track button that can do something."""
    stmt = (
        select(LibraryItem)
        .options(joinedload(LibraryItem.game), joinedload(LibraryItem.platform))
        .join(Game, Game.id == LibraryItem.game_id)
        .where(LibraryItem.status == LibraryStatus.WISHLIST, LibraryItem.track_for_sales.is_(False))
        .order_by(Game.name)
    )
    return list(db.scalars(stmt))


def list_library_items(db: Session, game_id: int, status: LibraryStatus | None = None) -> list[LibraryItem]:
    stmt = (
        select(LibraryItem)
        .options(
            joinedload(LibraryItem.platform),
            joinedload(LibraryItem.region),
            selectinload(LibraryItem.roms).selectinload(RomFile.save_states),
        )
        .where(LibraryItem.game_id == game_id)
    )
    if status is not None:
        stmt = stmt.where(LibraryItem.status == status)
    stmt = stmt.order_by(LibraryItem.id)
    return list(db.scalars(stmt))


def get_library_item(db: Session, item_id: int) -> LibraryItem | None:
    stmt = (
        select(LibraryItem)
        .options(
            joinedload(LibraryItem.platform),
            joinedload(LibraryItem.region),
            selectinload(LibraryItem.roms).selectinload(RomFile.save_states),
        )
        .where(LibraryItem.id == item_id)
    )
    return db.scalars(stmt).first()


def create_library_item(db: Session, **fields: Any) -> LibraryItem:
    item = LibraryItem(**fields)
    db.add(item)
    db.flush()
    return item


def update_library_item(db: Session, item: LibraryItem, **fields: Any) -> LibraryItem:
    for key, value in fields.items():
        setattr(item, key, value)
    db.flush()
    return item


def delete_library_item(db: Session, item: LibraryItem) -> None:
    db.delete(item)
    db.flush()
