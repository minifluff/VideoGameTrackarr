from datetime import datetime

from app.models.catalog import Game, GameCategory
from app.models.ignored_duplicate import IgnoredDuplicateGroup
from app.models.library import LibraryItem, LibraryStatus, MediaFormat
from app.repositories.accessory_repository import AccessoryWithStatus
from app.schemas.base import CamelModel
from app.schemas.library import LibraryItemResponse, library_item_from_orm
from app.services.hardware_reference_image_service import resolve_image_url
from app.services.itad_service import OnSaleItem
from app.services.nintendo_service import NintendoOnSaleItem
from app.services.platprices_service import PlatPricesOnSaleItem


class AttentionCountsResponse(CamelModel):
    """The four Insights attention tiles' counts — the same numbers the full
    list endpoints' lengths give, without fetching the lists."""

    missing_addons: int
    duplicates: int
    orphans: int
    on_sale: int


class DuplicateLibraryItemGroupResponse(CamelModel):
    game_id: int
    game_name: str
    game_slug: str | None
    game_uuid: str
    items: list[LibraryItemResponse]


def duplicate_group_from_orm(items: list[LibraryItem]) -> DuplicateLibraryItemGroupResponse:
    return DuplicateLibraryItemGroupResponse(
        game_id=items[0].game_id,
        game_name=items[0].game.name,
        game_slug=items[0].game.slug,
        game_uuid=items[0].game.uuid,
        items=[library_item_from_orm(item) for item in items],
    )


class IgnoreDuplicateGroupRequest(CamelModel):
    """Request model for the ignore endpoint. This was a plain snake_case BaseModel,
    but the frontend posts camelCase like every other request body — pydantic
    silently dropped gameId/platformId/regionId as unknown fields, game_id came
    up missing, and every ignore failed validation (422). CamelModel accepts
    both casings, so the frontend's payload and snake_case callers both work."""

    game_id: int
    status: LibraryStatus
    platform_id: int | None = None
    region_id: int | None = None
    format: MediaFormat | None = None
    edition: str | None = None


class IgnoredDuplicateGroupResponse(CamelModel):
    id: int
    game_id: int
    game_name: str
    game_slug: str | None
    game_uuid: str
    status: LibraryStatus
    platform_id: int | None
    platform_name: str | None
    region_id: int | None
    region_name: str | None
    format: MediaFormat | None
    edition: str | None


def ignored_duplicate_group_from_orm(row: IgnoredDuplicateGroup) -> IgnoredDuplicateGroupResponse:
    return IgnoredDuplicateGroupResponse(
        id=row.id,
        game_id=row.game_id,
        game_name=row.game.name,
        game_slug=row.game.slug,
        game_uuid=row.game.uuid,
        status=row.status,
        platform_id=row.platform_id,
        platform_name=row.platform.name if row.platform else None,
        region_id=row.region_id,
        region_name=row.region.name if row.region else None,
        format=row.format,
        edition=row.edition,
    )


class InsightGameRefResponse(CamelModel):
    id: int
    uuid: str
    name: str
    slug: str | None
    cover_url: str | None
    category: GameCategory | None
    first_release_date: int | None
    # GameCard needs these to decide greyscale/chip — every insights surface that builds one
    # of these refs must pass the real values (defaults below are only a safety net, not
    # something any real caller should rely on).
    owned: bool
    wishlisted: bool
    auto_discovered: bool


def insight_game_ref_from_orm(
    game: Game, *, owned: bool = False, wishlisted: bool = False
) -> InsightGameRefResponse:
    return InsightGameRefResponse(
        id=game.id,
        uuid=game.uuid,
        name=game.name,
        slug=game.slug,
        cover_url=game.cover_url,
        category=game.category,
        first_release_date=game.first_release_date,
        owned=owned,
        wishlisted=wishlisted,
        auto_discovered=game.auto_discovered,
    )


class MissingAddonsResponse(CamelModel):
    game: InsightGameRefResponse
    missing_addons: list[InsightGameRefResponse]


def missing_addons_from_orm(game: Game, missing_addons: list[tuple[Game, bool]]) -> MissingAddonsResponse:
    return MissingAddonsResponse(
        # The repository's own game_owned filter already guarantees this — see
        # insight_repository.find_missing_addons.
        game=insight_game_ref_from_orm(game, owned=True),
        missing_addons=[
            insight_game_ref_from_orm(addon, owned=False, wishlisted=wishlisted)
            for addon, wishlisted in missing_addons
        ],
    )


class InsightAccessoryRefResponse(CamelModel):
    id: int
    uuid: str
    official_name: str
    image_url: str | None
    manufacturer_name: str
    # No hardware reference catalog entry — the "Custom" chip, as on the Hardware page.
    is_custom: bool
    # Every row here is owned (that's the page's premise); these carry the rest of the
    # ownership the cards show — the wishlist heart and the ×N quantity badge.
    wishlisted: bool
    owned_quantity: int


def insight_accessory_ref_from_orm(with_status: AccessoryWithStatus) -> InsightAccessoryRefResponse:
    accessory = with_status.accessory
    return InsightAccessoryRefResponse(
        id=accessory.id,
        uuid=accessory.uuid,
        official_name=accessory.official_name,
        # Own upload first, then the linked reference entry's curated photo — the same rule as
        # the Hardware page (accessory._accessory_fields), so a catalog accessory isn't imageless
        # only here.
        image_url=accessory.image_url
        or (
            resolve_image_url(accessory.hardware_reference_entry.official_name)
            if accessory.hardware_reference_entry
            else None
        ),
        manufacturer_name=accessory.manufacturer.name,
        is_custom=accessory.hardware_reference_entry_id is None,
        wishlisted=with_status.wishlisted,
        owned_quantity=with_status.owned_quantity,
    )


class OnSaleItemResponse(CamelModel):
    library_item_id: int
    game: InsightGameRefResponse
    current_price_amount: float
    current_price_currency: str | None
    current_shop_name: str | None
    current_cut: int | None
    historical_low_amount: float | None
    historical_low_currency: str | None
    historical_low_shop_name: str | None
    historical_low_at: datetime | None
    target_price: float | None
    is_target_hit: bool


def on_sale_item_from_orm(item: OnSaleItem | PlatPricesOnSaleItem | NintendoOnSaleItem) -> OnSaleItemResponse:
    # ItadPriceCache, PlatPricesCache, and NintendoPriceCache deliberately share the same
    # field names (see models/platprices.py), so this works unchanged for any provider's
    # item.
    library_item = item.library_item
    cache = item.cache
    return OnSaleItemResponse(
        library_item_id=library_item.id,
        # On-sale tracking only ever applies to a wishlisted library_item (see
        # LibraryItem.track_for_sales) — this game is always at least wishlisted here,
        # regardless of whether it's *also* owned via a different library_item/platform,
        # which this ref alone can't distinguish. Frontend's OnSaleSection.tsx sets
        # wishlisted: true itself too (defensively, from before this field existed) — kept,
        # harmless now that both agree.
        game=insight_game_ref_from_orm(library_item.game, wishlisted=True),
        current_price_amount=cache.current_price_amount,
        current_price_currency=cache.current_price_currency,
        current_shop_name=cache.current_shop_name,
        current_cut=cache.current_cut,
        historical_low_amount=cache.historical_low_amount,
        historical_low_currency=cache.historical_low_currency,
        historical_low_shop_name=cache.historical_low_shop_name,
        historical_low_at=cache.historical_low_at,
        target_price=library_item.target_price,
        is_target_hit=item.is_target_hit,
    )
