from collections.abc import Callable
from urllib.parse import quote

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, get_db, get_session_factory
from app.core.security import TokenError, TokenType, create_gog_installer_download_token, decode_token
from app.models.system import User
from app.schemas.integrations import (
    EpicConnectRequest,
    EpicEntryResponse,
    EpicIgnoreResultResponse,
    EpicStatusResponse,
    EpicSyncResultResponse,
    GogConnectRequest,
    GogDownloadInstallerRequest,
    GogDownloadLinkResponse,
    GogDownloadResponse,
    GogEntryResponse,
    GogIgnoreResultResponse,
    GogInstallersResponse,
    GogQueueDownloadRequest,
    GogStatusResponse,
    GogStoreDetailsResponse,
    GogSyncResultResponse,
    GogWishlistEntryResponse,
    IgnoreResultResponse,
    ImportResetResponse,
    IntegrationsStatusResponse,
    PlayniteConfigRequest,
    PlayniteConfigResponse,
    PlayniteEntryResponse,
    PlayniteScanResponse,
    PlayniteSyncRequest,
    PlayniteSyncResultResponse,
    PlayniteTestRequest,
    PlayniteTestResponse,
    RelinkGogEntryRequest,
    RelinkSteamEntryRequest,
    SteamEntryResponse,
    SteamStoreDetailsResponse,
    SteamWishlistEntryResponse,
    SyncEpicEntriesRequest,
    SyncGogEntriesRequest,
    SyncResultResponse,
    SyncSteamEntriesRequest,
    UpdateSteamIdRequest,
    UpdateSyncPlatformRequest,
)
from app.services import (
    epic_service,
    gog_jobs,
    gog_service,
    gog_wishlist_service,
    import_reset_service,
    integrations_service,
    playnite_service,
    steam_service,
    steam_wishlist_service,
)
from app.services.epic_client import EpicAuthError
from app.services.exceptions import NotFoundError
from app.services.gog_client import GogAuthError
from app.services.playnite_service import PlayniteError
from app.services.steam_store_client import SteamStoreClient

router = APIRouter(tags=["integrations"], dependencies=[Depends(get_current_user)])


@router.get("/api/integrations", response_model=IntegrationsStatusResponse)
def get_integrations_status(current_user: User = Depends(get_current_user)) -> IntegrationsStatusResponse:
    return integrations_service.get_status(current_user)


@router.put("/api/integrations/steam", response_model=IntegrationsStatusResponse)
def update_steam_id(
    payload: UpdateSteamIdRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> IntegrationsStatusResponse:
    updated_user = integrations_service.set_steam_id(db, current_user, payload.steam_id_64)
    return integrations_service.get_status(updated_user)


@router.put("/api/integrations/steam/sync-platform", response_model=IntegrationsStatusResponse)
def update_steam_sync_platform(
    payload: UpdateSyncPlatformRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> IntegrationsStatusResponse:
    try:
        updated_user = integrations_service.set_sync_platform(db, current_user, "steam", payload.platform_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return integrations_service.get_status(updated_user)


@router.put("/api/integrations/gog/sync-platform", response_model=IntegrationsStatusResponse)
def update_gog_sync_platform(
    payload: UpdateSyncPlatformRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> IntegrationsStatusResponse:
    try:
        updated_user = integrations_service.set_sync_platform(db, current_user, "gog", payload.platform_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return integrations_service.get_status(updated_user)


@router.put("/api/integrations/epic/sync-platform", response_model=IntegrationsStatusResponse)
def update_epic_sync_platform(
    payload: UpdateSyncPlatformRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> IntegrationsStatusResponse:
    try:
        updated_user = integrations_service.set_sync_platform(db, current_user, "epic", payload.platform_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return integrations_service.get_status(updated_user)


@router.put(
    "/api/integrations/epic/sync-platform/android", response_model=IntegrationsStatusResponse
)
def update_epic_android_sync_platform(
    payload: UpdateSyncPlatformRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> IntegrationsStatusResponse:
    try:
        updated_user = integrations_service.set_sync_platform(
            db, current_user, "epic-android", payload.platform_id
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return integrations_service.get_status(updated_user)


@router.put("/api/integrations/epic/sync-platform/ios", response_model=IntegrationsStatusResponse)
def update_epic_ios_sync_platform(
    payload: UpdateSyncPlatformRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> IntegrationsStatusResponse:
    try:
        updated_user = integrations_service.set_sync_platform(
            db, current_user, "epic-ios", payload.platform_id
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return integrations_service.get_status(updated_user)


@router.get("/api/integrations/steam/entries", response_model=list[SteamEntryResponse])
def get_steam_entries(db: Session = Depends(get_db)) -> list[SteamEntryResponse]:
    return [_entry_response(item) for item in steam_service.list_entries(db)]


# --- Per-store import reset -----------------------------------------------------------
# Hidden settings only: wipe one store's sync-entry cache so its next import starts
# from scratch and re-fetches everything. Only the *LibraryEntry rows are deleted
# (plus Steam wishlist rows, which are part of the Steam import) — library games
# are never touched. Mirrors the Playnite clear-cache endpoint below.
@router.post("/api/integrations/steam/reset-import", response_model=ImportResetResponse)
def reset_steam_import(db: Session = Depends(get_db)) -> ImportResetResponse:
    return ImportResetResponse.model_validate(import_reset_service.reset_steam_import(db))


@router.post("/api/integrations/gog/reset-import", response_model=ImportResetResponse)
def reset_gog_import(db: Session = Depends(get_db)) -> ImportResetResponse:
    return ImportResetResponse.model_validate(import_reset_service.reset_gog_import(db))


@router.post("/api/integrations/epic/reset-import", response_model=ImportResetResponse)
def reset_epic_import(db: Session = Depends(get_db)) -> ImportResetResponse:
    return ImportResetResponse.model_validate(import_reset_service.reset_epic_import(db))


@router.post("/api/integrations/steam/sync", response_model=SyncResultResponse)
def sync_steam_entries(payload: SyncSteamEntriesRequest, db: Session = Depends(get_db)) -> SyncResultResponse:
    return SyncResultResponse.model_validate(steam_service.sync_entries(db, payload.steam_app_ids))


# Both bulk Ignore routes sit above every /steam/{steam_app_id}/... route: declared after
# them, "/steam/wishlist/ignore" would match "/steam/{steam_app_id}/ignore" first and fail
# with a 422 on "wishlist".
@router.post("/api/integrations/steam/ignore", response_model=IgnoreResultResponse)
def ignore_steam_entries(payload: SyncSteamEntriesRequest, db: Session = Depends(get_db)) -> IgnoreResultResponse:
    return IgnoreResultResponse.model_validate(steam_service.ignore_entries(db, payload.steam_app_ids))


@router.post("/api/integrations/steam/wishlist/ignore", response_model=IgnoreResultResponse)
def ignore_steam_wishlist_entries(
    payload: SyncSteamEntriesRequest, db: Session = Depends(get_db)
) -> IgnoreResultResponse:
    return IgnoreResultResponse.model_validate(steam_wishlist_service.ignore_entries(db, payload.steam_app_ids))


@router.post("/api/integrations/steam/{steam_app_id}/ignore", response_model=SteamEntryResponse)
def ignore_steam_entry(steam_app_id: int, db: Session = Depends(get_db)) -> SteamEntryResponse:
    return _entry_response(steam_service.ignore_entry(db, steam_app_id))


@router.post("/api/integrations/steam/{steam_app_id}/unignore", response_model=SteamEntryResponse)
def unignore_steam_entry(steam_app_id: int, db: Session = Depends(get_db)) -> SteamEntryResponse:
    return _entry_response(steam_service.unignore_entry(db, steam_app_id))


@router.post("/api/integrations/steam/{steam_app_id}/relink", response_model=SteamEntryResponse)
def relink_steam_entry(
    steam_app_id: int, payload: RelinkSteamEntryRequest, db: Session = Depends(get_db)
) -> SteamEntryResponse:
    return _entry_response(steam_service.relink_entry(db, steam_app_id, payload.game_id))


@router.post("/api/integrations/steam/{steam_app_id}/unlink", response_model=SteamEntryResponse)
def unlink_steam_entry(steam_app_id: int, db: Session = Depends(get_db)) -> SteamEntryResponse:
    return _entry_response(steam_service.unlink_entry(db, steam_app_id))


@router.get("/api/integrations/steam/{steam_app_id}/store-details", response_model=SteamStoreDetailsResponse)
async def get_steam_store_details(steam_app_id: int) -> SteamStoreDetailsResponse:
    async with SteamStoreClient() as client:
        details = await client.get_app_details(steam_app_id)
    if details is None:
        raise NotFoundError(f"No Steam store page found for app {steam_app_id}")
    return SteamStoreDetailsResponse(name=details.name, summary=details.summary, cover_url=details.cover_url)


@router.get("/api/integrations/steam/wishlist/entries", response_model=list[SteamWishlistEntryResponse])
def get_steam_wishlist_entries(db: Session = Depends(get_db)) -> list[SteamWishlistEntryResponse]:
    return [_wishlist_entry_response(item) for item in steam_wishlist_service.list_entries(db)]


@router.post("/api/integrations/steam/wishlist/sync", response_model=SyncResultResponse)
def sync_steam_wishlist_entries(
    payload: SyncSteamEntriesRequest, db: Session = Depends(get_db)
) -> SyncResultResponse:
    return SyncResultResponse.model_validate(steam_wishlist_service.sync_entries(db, payload.steam_app_ids))


@router.post(
    "/api/integrations/steam/wishlist/{steam_app_id}/ignore", response_model=SteamWishlistEntryResponse
)
def ignore_steam_wishlist_entry(steam_app_id: int, db: Session = Depends(get_db)) -> SteamWishlistEntryResponse:
    return _wishlist_entry_response(steam_wishlist_service.ignore_entry(db, steam_app_id))


@router.post(
    "/api/integrations/steam/wishlist/{steam_app_id}/unignore", response_model=SteamWishlistEntryResponse
)
def unignore_steam_wishlist_entry(steam_app_id: int, db: Session = Depends(get_db)) -> SteamWishlistEntryResponse:
    return _wishlist_entry_response(steam_wishlist_service.unignore_entry(db, steam_app_id))


@router.post(
    "/api/integrations/steam/wishlist/{steam_app_id}/relink", response_model=SteamWishlistEntryResponse
)
def relink_steam_wishlist_entry(
    steam_app_id: int, payload: RelinkSteamEntryRequest, db: Session = Depends(get_db)
) -> SteamWishlistEntryResponse:
    return _wishlist_entry_response(steam_wishlist_service.relink_entry(db, steam_app_id, payload.game_id))


@router.post(
    "/api/integrations/steam/wishlist/{steam_app_id}/unlink", response_model=SteamWishlistEntryResponse
)
def unlink_steam_wishlist_entry(steam_app_id: int, db: Session = Depends(get_db)) -> SteamWishlistEntryResponse:
    return _wishlist_entry_response(steam_wishlist_service.unlink_entry(db, steam_app_id))


@router.get("/api/integrations/gog/status", response_model=GogStatusResponse)
def get_gog_status(current_user: User = Depends(get_current_user)) -> GogStatusResponse:
    return GogStatusResponse.model_validate(gog_service.get_status(current_user))


@router.post("/api/integrations/gog/connect", response_model=GogStatusResponse)
async def connect_gog(
    payload: GogConnectRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> GogStatusResponse:
    # A bad/expired code or a revoked login is user-fixable (sign in again), not a
    # server error — 422, like the Playnite connection test below.
    try:
        updated_user = await gog_service.connect(db, current_user, payload.redirect_url)
    except GogAuthError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return GogStatusResponse.model_validate(gog_service.get_status(updated_user))


@router.post("/api/integrations/gog/disconnect", response_model=GogStatusResponse)
def disconnect_gog(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> GogStatusResponse:
    updated_user = gog_service.disconnect(db, current_user)
    return GogStatusResponse.model_validate(gog_service.get_status(updated_user))


@router.get("/api/integrations/gog/entries", response_model=list[GogEntryResponse])
def get_gog_entries(db: Session = Depends(get_db)) -> list[GogEntryResponse]:
    return [_gog_entry_response(item) for item in gog_service.list_entries(db)]


@router.post("/api/integrations/gog/sync", response_model=GogSyncResultResponse)
def sync_gog_entries(payload: SyncGogEntriesRequest, db: Session = Depends(get_db)) -> GogSyncResultResponse:
    return GogSyncResultResponse.model_validate(gog_service.sync_entries(db, payload.gog_product_ids))


# --- GOG wishlist --------------------------------------------------------------------------
# Mirrors the Steam wishlist routes above. This block sits above every
# /gog/{gog_product_id}/... route: declared after them, "/gog/wishlist/ignore"
# would match "/gog/{gog_product_id}/ignore" first and fail with a 422 on "wishlist".
@router.get("/api/integrations/gog/wishlist/entries", response_model=list[GogWishlistEntryResponse])
def get_gog_wishlist_entries(db: Session = Depends(get_db)) -> list[GogWishlistEntryResponse]:
    return [_gog_wishlist_entry_response(item) for item in gog_wishlist_service.list_entries(db)]


@router.post("/api/integrations/gog/wishlist/sync", response_model=GogSyncResultResponse)
def sync_gog_wishlist_entries(
    payload: SyncGogEntriesRequest, db: Session = Depends(get_db)
) -> GogSyncResultResponse:
    return GogSyncResultResponse.model_validate(gog_wishlist_service.sync_entries(db, payload.gog_product_ids))


@router.post("/api/integrations/gog/wishlist/ignore", response_model=GogIgnoreResultResponse)
def ignore_gog_wishlist_entries(
    payload: SyncGogEntriesRequest, db: Session = Depends(get_db)
) -> GogIgnoreResultResponse:
    return GogIgnoreResultResponse.model_validate(gog_wishlist_service.ignore_entries(db, payload.gog_product_ids))


@router.post(
    "/api/integrations/gog/wishlist/{gog_product_id}/ignore", response_model=GogWishlistEntryResponse
)
def ignore_gog_wishlist_entry(gog_product_id: int, db: Session = Depends(get_db)) -> GogWishlistEntryResponse:
    return _gog_wishlist_entry_response(gog_wishlist_service.ignore_entry(db, gog_product_id))


@router.post(
    "/api/integrations/gog/wishlist/{gog_product_id}/unignore", response_model=GogWishlistEntryResponse
)
def unignore_gog_wishlist_entry(
    gog_product_id: int, db: Session = Depends(get_db)
) -> GogWishlistEntryResponse:
    return _gog_wishlist_entry_response(gog_wishlist_service.unignore_entry(db, gog_product_id))


@router.post(
    "/api/integrations/gog/wishlist/{gog_product_id}/relink", response_model=GogWishlistEntryResponse
)
def relink_gog_wishlist_entry(
    gog_product_id: int, payload: RelinkGogEntryRequest, db: Session = Depends(get_db)
) -> GogWishlistEntryResponse:
    return _gog_wishlist_entry_response(gog_wishlist_service.relink_entry(db, gog_product_id, payload.game_id))


@router.post(
    "/api/integrations/gog/wishlist/{gog_product_id}/unlink", response_model=GogWishlistEntryResponse
)
def unlink_gog_wishlist_entry(gog_product_id: int, db: Session = Depends(get_db)) -> GogWishlistEntryResponse:
    return _gog_wishlist_entry_response(gog_wishlist_service.unlink_entry(db, gog_product_id))


# The bulk Ignore route sits above every /gog/{gog_product_id}/... route: declared after
# them, "/gog/ignore" would match "/gog/{gog_product_id}/ignore" first and fail
# with a 422 on "ignore".
@router.post("/api/integrations/gog/ignore", response_model=GogIgnoreResultResponse)
def ignore_gog_entries(payload: SyncGogEntriesRequest, db: Session = Depends(get_db)) -> GogIgnoreResultResponse:
    return GogIgnoreResultResponse.model_validate(gog_service.ignore_entries(db, payload.gog_product_ids))


@router.post("/api/integrations/gog/{gog_product_id}/ignore", response_model=GogEntryResponse)
def ignore_gog_entry(gog_product_id: int, db: Session = Depends(get_db)) -> GogEntryResponse:
    return _gog_entry_response(gog_service.ignore_entry(db, gog_product_id))


@router.post("/api/integrations/gog/{gog_product_id}/unignore", response_model=GogEntryResponse)
def unignore_gog_entry(gog_product_id: int, db: Session = Depends(get_db)) -> GogEntryResponse:
    return _gog_entry_response(gog_service.unignore_entry(db, gog_product_id))


@router.post("/api/integrations/gog/{gog_product_id}/relink", response_model=GogEntryResponse)
def relink_gog_entry(
    gog_product_id: int, payload: RelinkGogEntryRequest, db: Session = Depends(get_db)
) -> GogEntryResponse:
    return _gog_entry_response(gog_service.relink_entry(db, gog_product_id, payload.game_id))


@router.post("/api/integrations/gog/{gog_product_id}/unlink", response_model=GogEntryResponse)
def unlink_gog_entry(gog_product_id: int, db: Session = Depends(get_db)) -> GogEntryResponse:
    return _gog_entry_response(gog_service.unlink_entry(db, gog_product_id))


# --- Epic Store Sync -------------------------------------------------------------------------


@router.get("/api/integrations/epic", response_model=EpicStatusResponse)
def get_epic_status(current_user: User = Depends(get_current_user)) -> EpicStatusResponse:
    return EpicStatusResponse.model_validate(epic_service.get_status(current_user))


@router.post("/api/integrations/epic/connect", response_model=EpicStatusResponse)
async def connect_epic(
    payload: EpicConnectRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> EpicStatusResponse:
    # Like GOG's: a bad or spent sign-in is fixed by signing in again, so a 422.
    try:
        updated_user = await epic_service.connect(db, current_user, payload.pasted)
    except EpicAuthError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return EpicStatusResponse.model_validate(epic_service.get_status(updated_user))


@router.post("/api/integrations/epic/disconnect", response_model=EpicStatusResponse)
def disconnect_epic(
    db: Session = Depends(get_db), current_user: User = Depends(get_current_user)
) -> EpicStatusResponse:
    return EpicStatusResponse.model_validate(epic_service.get_status(epic_service.disconnect(db, current_user)))


@router.get("/api/integrations/epic/entries", response_model=list[EpicEntryResponse])
def get_epic_entries(db: Session = Depends(get_db)) -> list[EpicEntryResponse]:
    return [_epic_entry_response(db, item) for item in epic_service.list_entries(db)]


@router.post("/api/integrations/epic/sync", response_model=EpicSyncResultResponse)
def sync_epic_entries(payload: SyncEpicEntriesRequest, db: Session = Depends(get_db)) -> EpicSyncResultResponse:
    return EpicSyncResultResponse.model_validate(epic_service.sync_entries(db, payload.epic_catalog_item_ids))


# The bulk Ignore route sits above every /epic/{catalog_item_id}/... route: declared after
# them, "/epic/ignore" would match "/epic/{catalog_item_id}/ignore" first and fail
# with a 422 on "ignore".
@router.post("/api/integrations/epic/ignore", response_model=EpicIgnoreResultResponse)
def ignore_epic_entries(payload: SyncEpicEntriesRequest, db: Session = Depends(get_db)) -> EpicIgnoreResultResponse:
    return EpicIgnoreResultResponse.model_validate(epic_service.ignore_entries(db, payload.epic_catalog_item_ids))


@router.post("/api/integrations/epic/{catalog_item_id}/ignore", response_model=EpicEntryResponse)
def ignore_epic_entry(catalog_item_id: str, db: Session = Depends(get_db)) -> EpicEntryResponse:
    return _epic_entry_response(db, epic_service.ignore_entry(db, catalog_item_id))


@router.post("/api/integrations/epic/{catalog_item_id}/unignore", response_model=EpicEntryResponse)
def unignore_epic_entry(catalog_item_id: str, db: Session = Depends(get_db)) -> EpicEntryResponse:
    return _epic_entry_response(db, epic_service.unignore_entry(db, catalog_item_id))


@router.post("/api/integrations/epic/{catalog_item_id}/relink", response_model=EpicEntryResponse)
def relink_epic_entry(
    catalog_item_id: str, payload: RelinkSteamEntryRequest, db: Session = Depends(get_db)
) -> EpicEntryResponse:
    return _epic_entry_response(db, epic_service.relink_entry(db, catalog_item_id, payload.game_id))


@router.post("/api/integrations/epic/{catalog_item_id}/unlink", response_model=EpicEntryResponse)
def unlink_epic_entry(catalog_item_id: str, db: Session = Depends(get_db)) -> EpicEntryResponse:
    return _epic_entry_response(db, epic_service.unlink_entry(db, catalog_item_id))


@router.get("/api/integrations/epic/{catalog_item_id}/store-details", response_model=GogStoreDetailsResponse)
def get_epic_store_details(catalog_item_id: str, db: Session = Depends(get_db)) -> GogStoreDetailsResponse:
    return GogStoreDetailsResponse.model_validate(epic_service.get_store_details(db, catalog_item_id))


@router.get("/api/integrations/gog/games/{game_id}/installers", response_model=GogInstallersResponse)
async def get_gog_installers(
    game_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    session_factory: Callable[[], Session] = Depends(get_session_factory),
) -> GogInstallersResponse:
    # Self-heal the drainer race (see gog_jobs.ensure_download_job_running): a row
    # queued while the drainer found an empty queue still gets picked up on the
    # next read of this page.
    gog_jobs.ensure_download_job_running(db, session_factory)
    try:
        result = await gog_service.get_installers(db, current_user, game_id)
    except GogAuthError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return GogInstallersResponse.model_validate(result)


@router.post(
    "/api/integrations/gog/games/{game_id}/installers/queue", response_model=GogDownloadResponse
)
async def queue_gog_installer_download(
    game_id: int,
    payload: GogQueueDownloadRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    session_factory: Callable[[], Session] = Depends(get_session_factory),
) -> GogDownloadResponse:
    try:
        result = await gog_service.queue_download(db, current_user, game_id, payload.installer_id, payload.file_id)
    except GogAuthError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    gog_jobs.ensure_download_job_running(db, session_factory)
    return GogDownloadResponse.model_validate(result)


@router.post(
    "/api/integrations/gog/games/{game_id}/installers/download", response_model=GogInstallersResponse
)
async def download_gog_installer(
    game_id: int,
    payload: GogDownloadInstallerRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
    session_factory: Callable[[], Session] = Depends(get_session_factory),
) -> GogInstallersResponse:
    """Queues every part of one installer for download to the server and starts the
    download job if it isn't running."""
    try:
        await gog_service.queue_installer(db, current_user, game_id, payload.product_id, payload.installer_id)
        result = await gog_service.get_installers(db, current_user, game_id)
    except GogAuthError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    gog_jobs.ensure_download_job_running(db, session_factory)
    return GogInstallersResponse.model_validate(result)


@router.post(
    "/api/integrations/gog/games/{game_id}/installers/upload",
    response_model=GogDownloadResponse,
    status_code=status.HTTP_201_CREATED,
)
def upload_gog_installer(
    game_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> GogDownloadResponse:
    """Upload an installer file for a copy that takes uploads (a DRM-Free digital
    copy, or an Abandonware/Other copy) straight to the NAS — no GOG product, no
    CDN, no queue: the file streams to disk and the row is completed immediately,
    so Download serves it right away. Re-uploading the same filename replaces
    the file. Only for games with such a copy."""
    try:
        result = gog_service.upload_installer(db, game_id, file.file, file.filename or "")
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return GogDownloadResponse.model_validate(result)


@router.post(
    "/api/integrations/gog/games/{game_id}/installers/{file_id}/file-link",
    response_model=GogDownloadLinkResponse,
)
def create_gog_installer_file_link(
    game_id: int,
    file_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> GogDownloadLinkResponse:
    """A short-lived tokenized URL for a completed download: the file can be many GB,
    so the browser navigates to it directly (streamed to disk) instead of a script
    holding it in memory — and a plain navigation can't carry an Authorization
    header. Mirrors the full-backup download link."""
    path = gog_service.get_download_file_path(db, game_id, file_id)
    token = create_gog_installer_download_token(current_user.id, game_id, file_id)
    return GogDownloadLinkResponse(
        url=f"/api/integrations/gog/games/{game_id}/installers/{file_id}/file/{token}/{quote(path.name)}"
    )


@router.delete(
    "/api/integrations/gog/games/{game_id}/installers/{file_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_gog_installer(
    game_id: int,
    file_id: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> None:
    """Deletes a completed installer from the NAS and drops its row — the game
    goes back to offering Cache Download (GOG) or Upload. Only completed
    installers can be deleted; the frontend asks first."""
    gog_service.delete_installer(db, game_id, file_id)


# The tokenized file route carries no Authorization header (plain browser navigation),
# so it lives on its own router without the router-wide get_current_user dependency —
# same shape as import_export.download_router.
download_router = APIRouter(tags=["integrations"])


@download_router.get("/api/integrations/gog/games/{game_id}/installers/{file_id}/file/{token}/{filename}")
def download_gog_installer_file_by_token(
    game_id: int, file_id: str, token: str, filename: str, db: Session = Depends(get_db)
) -> FileResponse:
    try:
        payload = decode_token(token, TokenType.GOG_INSTALLER_DOWNLOAD)
    except TokenError as exc:
        raise HTTPException(status_code=401, detail="Invalid or expired download link") from exc
    if payload.get("game") != game_id or payload.get("file") != file_id:
        raise HTTPException(status_code=401, detail="Invalid or expired download link")
    if db.get(User, int(payload["sub"])) is None:
        raise HTTPException(status_code=401, detail="Invalid or expired download link")
    path = gog_service.get_download_file_path(db, game_id, file_id)
    return FileResponse(path, media_type="application/octet-stream", filename=path.name)


def _epic_entry_response(db: Session, item: epic_service.EpicEntryWithStatus) -> EpicEntryResponse:
    entry = item.entry
    game = entry.game
    return EpicEntryResponse(
        epic_catalog_item_id=entry.epic_catalog_item_id,
        epic_name=entry.epic_name,
        status=item.status.value,
        game_id=game.id if game else None,
        game_name=game.name if game else None,
        game_slug=game.slug if game else None,
        game_cover_url=game.cover_url if game else None,
        epic_cover_url=entry.epic_cover_url,
        # Always the platform the row will land on: the stored tag-decided platform,
        # else the platform picked for Epic Store Sync, resolved server-side.
        platform_name=epic_service.effective_platform(db, entry).name,
    )


def _gog_wishlist_entry_response(item: "gog_wishlist_service.GogWishlistEntryWithStatus") -> GogWishlistEntryResponse:
    entry = item.entry
    game = entry.game
    return GogWishlistEntryResponse(
        gog_product_id=entry.gog_product_id,
        gog_name=entry.gog_name,
        status=item.status.value,
        game_id=game.id if game else None,
        game_name=game.name if game else None,
        game_slug=game.slug if game else None,
        game_cover_url=game.cover_url if game else None,
        parent_game_id=game.parent_game_id if game else None,
    )


def _gog_entry_response(item: "gog_service.GogEntryWithStatus") -> GogEntryResponse:
    entry = item.entry
    game = entry.game
    return GogEntryResponse(
        gog_product_id=entry.gog_product_id,
        gog_name=entry.gog_name,
        status=item.status.value,
        game_id=game.id if game else None,
        game_name=game.name if game else None,
        game_slug=game.slug if game else None,
        game_cover_url=game.cover_url if game else None,
        parent_game_id=game.parent_game_id if game else None,
    )


def _wishlist_entry_response(
    item: "steam_wishlist_service.SteamWishlistEntryWithStatus",
) -> SteamWishlistEntryResponse:
    entry = item.entry
    game = entry.game
    return SteamWishlistEntryResponse(
        steam_app_id=entry.steam_app_id,
        steam_name=entry.steam_name,
        wishlist_added_at=entry.wishlist_added_at,
        status=item.status.value,
        game_id=game.id if game else None,
        game_name=game.name if game else None,
        game_slug=game.slug if game else None,
        game_cover_url=game.cover_url if game else None,
        parent_game_id=game.parent_game_id if game else None,
    )


def _entry_response(item: "steam_service.SteamEntryWithStatus") -> SteamEntryResponse:
    entry = item.entry
    game = entry.game
    return SteamEntryResponse(
        steam_app_id=entry.steam_app_id,
        steam_name=entry.steam_name,
        steam_playtime_minutes=entry.steam_playtime_minutes,
        steam_last_played_at=entry.steam_last_played_at,
        status=item.status.value,
        game_id=game.id if game else None,
        game_name=game.name if game else None,
        game_slug=game.slug if game else None,
        game_cover_url=game.cover_url if game else None,
        vgt_playtime_minutes=item.vgt_playtime_minutes,
        parent_game_id=game.parent_game_id if game else None,
    )


@router.put("/api/integrations/playnite", response_model=PlayniteConfigResponse)
def update_playnite_config(
    payload: PlayniteConfigRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PlayniteConfigResponse:
    updated_user = playnite_service.set_config(
        db, current_user, payload.smb_path, payload.smb_username, payload.smb_password
    )
    return PlayniteConfigResponse.model_validate(playnite_service.get_config(updated_user))


@router.get("/api/integrations/playnite", response_model=PlayniteConfigResponse)
def get_playnite_config(current_user: User = Depends(get_current_user)) -> PlayniteConfigResponse:
    return PlayniteConfigResponse.model_validate(playnite_service.get_config(current_user))


@router.post("/api/integrations/playnite/test", response_model=PlayniteTestResponse)
def test_playnite_connection(
    payload: PlayniteTestRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PlayniteTestResponse:
    # Blank fields fall back to the saved config, so testing works without retyping
    # the password every time.
    saved = playnite_service.get_config(current_user)
    smb_path = payload.smb_path or saved.get("smb_path")
    smb_username = payload.smb_username if payload.smb_username is not None else saved.get("smb_username")
    smb_password = payload.smb_password or (current_user.playnite_smb_password or None)
    try:
        playnite_service.test_connection(smb_path or "", smb_username, smb_password)
    except PlayniteError as exc:
        return PlayniteTestResponse(ok=False, message=str(exc))
    return PlayniteTestResponse(ok=True, message="Connection successful.")


@router.post("/api/integrations/playnite/scan", response_model=PlayniteScanResponse)
def scan_playnite_library(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> PlayniteScanResponse:
    try:
        result = playnite_service.scan_library(db, current_user)
    except PlayniteError as exc:
        # 422 (not 500): this is a user-fixable config/network problem, not a server bug.
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    return PlayniteScanResponse.model_validate(result)


@router.post("/api/integrations/playnite/clear-cache")
def clear_playnite_cache(db: Session = Depends(get_db)) -> dict[str, int]:
    return playnite_service.clear_cache(db)


@router.get("/api/integrations/playnite/entries", response_model=list[PlayniteEntryResponse])
def get_playnite_entries(db: Session = Depends(get_db)) -> list[PlayniteEntryResponse]:
    return [_playnite_entry_response(item) for item in playnite_service.list_entries(db)]


@router.post("/api/integrations/playnite/sync", response_model=PlayniteSyncResultResponse)
def sync_playnite_entries(payload: PlayniteSyncRequest, db: Session = Depends(get_db)) -> PlayniteSyncResultResponse:
    return PlayniteSyncResultResponse.model_validate(playnite_service.sync_entries(db, payload.playnite_ids))


@router.post("/api/integrations/playnite/{playnite_id}/ignore", response_model=PlayniteEntryResponse)
def ignore_playnite_entry(playnite_id: str, db: Session = Depends(get_db)) -> PlayniteEntryResponse:
    return _playnite_entry_response(playnite_service.ignore_entry(db, playnite_id))


@router.post("/api/integrations/playnite/{playnite_id}/unignore", response_model=PlayniteEntryResponse)
def unignore_playnite_entry(playnite_id: str, db: Session = Depends(get_db)) -> PlayniteEntryResponse:
    return _playnite_entry_response(playnite_service.unignore_entry(db, playnite_id))


def _playnite_entry_response(item: "playnite_service.PlayniteEntryWithStatus") -> PlayniteEntryResponse:
    entry = item.entry
    game = entry.game
    return PlayniteEntryResponse(
        playnite_id=entry.playnite_id,
        playnite_name=entry.playnite_name,
        playnite_platform=entry.playnite_platform,
        playtime_minutes=entry.playnite_playtime_minutes,
        playnite_tags=entry.playnite_tags,
        status=item.status.value,
        game_id=game.id if game else None,
        game_name=game.name if game else None,
        dismissed=entry.dismissed,
    )
