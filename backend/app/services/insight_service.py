import time
from typing import Any

from sqlalchemy.orm import Session

from app.models.catalog import Game
from app.models.ignored_duplicate import IgnoredDuplicateGroup
from app.models.library import LibraryItem, LibraryStatus, MediaFormat
from app.repositories import insight_repository
from app.repositories.accessory_repository import AccessoryWithStatus
from app.services import itad_service, nintendo_service, platprices_service


def find_duplicate_library_items(db: Session) -> list[list[LibraryItem]]:
    return insight_repository.find_duplicate_library_items(db)


def list_ignored_duplicate_groups(db: Session) -> list[IgnoredDuplicateGroup]:
    return insight_repository.list_ignored_duplicate_groups(db)


def ignore_duplicate_group(
    db: Session,
    game_id: int,
    status: LibraryStatus,
    platform_id: int | None,
    region_id: int | None,
    format: MediaFormat | None,
    edition: str | None,
) -> IgnoredDuplicateGroup:
    return insight_repository.ignore_duplicate_group(db, game_id, status, platform_id, region_id, format, edition)


def unignore_duplicate_group(db: Session, ignored_id: int) -> bool:
    return insight_repository.unignore_duplicate_group(db, ignored_id)


def find_missing_addons(db: Session, **filters: Any) -> list[tuple[Game, list[tuple[Game, bool]]]]:
    return insight_repository.find_missing_addons(db, **filters)


def find_accessories_without_owned_hardware(db: Session) -> list[AccessoryWithStatus]:
    return insight_repository.find_accessories_without_owned_hardware(db)


def get_attention_counts(db: Session) -> dict[str, int]:
    """The four Insights attention tiles' counts, without fetching the full
    lists behind them (missing addons, duplicate groups, orphaned
    accessories, on-sale items). Each count equals the corresponding list
    endpoint's length. The on-sale count still runs the three provider
    queries (those rows carry no cheaper count), so it is the same cost as
    the list endpoint today — the saving is the missing-addons/duplicates/
    orphans lists no longer being fetched just for their lengths."""
    return {
        "missing_addons": insight_repository.count_missing_addons(db),
        "duplicates": insight_repository.count_duplicate_library_items(db),
        "orphans": insight_repository.count_accessories_without_owned_hardware(db),
        "on_sale": (
            len(itad_service.list_on_sale_items(db))
            + len(platprices_service.list_on_sale_items(db))
            + len(nintendo_service.list_on_sale_items(db))
        ),
    }


# Sale data only changes when prices sync, but get_on_sale_game_ids is called on
# nearly every page load (games list, collections, series, dashboard) and runs two
# provider queries each time — cache the id set briefly per process. A stale badge
# for under a minute after a price sync is an acceptable trade. The cache is keyed
# to the session's engine so a different database never sees another one's ids.
_ON_SALE_CACHE_TTL_SECONDS = 60.0
_on_sale_cache: tuple[object, float, frozenset[int]] | None = None


def get_on_sale_game_ids(db: Session) -> frozenset[int]:
    """Every game with at least one wishlisted, provider-eligible item currently on sale —
    feeds the On Sale badge shown on game cards everywhere (list, details, collections,
    series, dashboard), not just the dedicated Insights -> On Sale page."""
    global _on_sale_cache
    now = time.monotonic()
    if (
        _on_sale_cache is not None
        and _on_sale_cache[0] is db.bind
        and now - _on_sale_cache[1] < _ON_SALE_CACHE_TTL_SECONDS
    ):
        return _on_sale_cache[2]
    itad_ids = {item.library_item.game_id for item in itad_service.list_on_sale_items(db)}
    platprices_ids = {item.library_item.game_id for item in platprices_service.list_on_sale_items(db)}
    result = frozenset(itad_ids | platprices_ids)
    _on_sale_cache = (db.bind, now, result)
    return result
