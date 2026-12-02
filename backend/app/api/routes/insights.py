from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db
from app.api.routes.game_filters import GameFilterParams
from app.schemas.insights import (
    AttentionCountsResponse,
    DuplicateLibraryItemGroupResponse,
    IgnoredDuplicateGroupResponse,
    IgnoreDuplicateGroupRequest,
    InsightAccessoryRefResponse,
    MissingAddonsResponse,
    OnSaleItemResponse,
    duplicate_group_from_orm,
    ignored_duplicate_group_from_orm,
    insight_accessory_ref_from_orm,
    missing_addons_from_orm,
    on_sale_item_from_orm,
)
from app.services import insight_service, itad_service, nintendo_service, platprices_service

router = APIRouter(prefix="/api/insights", tags=["insights"], dependencies=[Depends(get_current_user)])


@router.get("/duplicate-library-items", response_model=list[DuplicateLibraryItemGroupResponse])
def list_duplicate_library_items(db: Session = Depends(get_db)) -> list[DuplicateLibraryItemGroupResponse]:
    groups = insight_service.find_duplicate_library_items(db)
    return [duplicate_group_from_orm(group) for group in groups]


@router.post("/duplicate-library-items/ignore", response_model=IgnoredDuplicateGroupResponse)
def ignore_duplicate_library_items(
    payload: IgnoreDuplicateGroupRequest, db: Session = Depends(get_db)
) -> IgnoredDuplicateGroupResponse:
    row = insight_service.ignore_duplicate_group(
        db,
        payload.game_id,
        payload.status,
        payload.platform_id,
        payload.region_id,
        payload.format,
        payload.edition,
    )
    return ignored_duplicate_group_from_orm(row)


@router.get("/duplicate-library-items/ignored", response_model=list[IgnoredDuplicateGroupResponse])
def list_ignored_duplicate_library_items(
    db: Session = Depends(get_db),
) -> list[IgnoredDuplicateGroupResponse]:
    rows = insight_service.list_ignored_duplicate_groups(db)
    return [ignored_duplicate_group_from_orm(row) for row in rows]


@router.post("/duplicate-library-items/ignored/{ignored_id}/unignore")
def unignore_duplicate_library_items(ignored_id: int, db: Session = Depends(get_db)) -> Response:
    if not insight_service.unignore_duplicate_group(db, ignored_id):
        raise HTTPException(status_code=404, detail="Ignored duplicate group not found")
    return Response(status_code=204)


@router.get("/missing-addons", response_model=list[MissingAddonsResponse])
def list_missing_addons(
    params: GameFilterParams = Depends(), db: Session = Depends(get_db)
) -> list[MissingAddonsResponse]:
    results = insight_service.find_missing_addons(db, **vars(params))
    return [missing_addons_from_orm(game, missing) for game, missing in results]


@router.get("/accessories-without-owned-hardware", response_model=list[InsightAccessoryRefResponse])
def list_accessories_without_owned_hardware(db: Session = Depends(get_db)) -> list[InsightAccessoryRefResponse]:
    accessories = insight_service.find_accessories_without_owned_hardware(db)
    return [insight_accessory_ref_from_orm(accessory) for accessory in accessories]


@router.get("/attention-counts", response_model=AttentionCountsResponse)
def get_attention_counts(db: Session = Depends(get_db)) -> AttentionCountsResponse:
    """The four attention tiles' counts, without the full lists behind them
    (InsightsPage and DashboardPage tiles only render the numbers)."""
    return AttentionCountsResponse(**insight_service.get_attention_counts(db))


@router.get("/on-sale", response_model=list[OnSaleItemResponse])
def list_on_sale(db: Session = Depends(get_db)) -> list[OnSaleItemResponse]:
    # Each provider covers a disjoint set of platforms (see itad_service/platprices_service/
    # nintendo_service's own eligibility gates) — merge all three lists and re-sort rather
    # than picking one, so a PC, a PS5, and a Switch wishlist row can all show up together,
    # target-hit first then discount % descending.
    items = (
        itad_service.list_on_sale_items(db)
        + platprices_service.list_on_sale_items(db)
        + nintendo_service.list_on_sale_items(db)
    )
    items.sort(key=lambda entry: (not entry.is_target_hit, -(entry.cache.current_cut or 0)))
    return [on_sale_item_from_orm(item) for item in items]
