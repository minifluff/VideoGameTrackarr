from datetime import datetime

from pydantic import Field

from app.schemas.base import CamelModel


class IntegrationsStatusResponse(CamelModel):
    igdb_configured: bool
    steam_api_key_configured: bool
    steam_id_64: str | None
    itad_configured: bool
    itad_country: str
    platprices_configured: bool
    platprices_region: str
    nintendo_country: str
    playnite_configured: bool
    retroachievements_configured: bool
    retroachievements_username: str | None
    gog_configured: bool
    gog_username: str | None
    epic_connected: bool
    epic_display_name: str | None
    steam_sync_platform_id: int | None
    gog_sync_platform_id: int | None
    epic_sync_platform_id: int | None
    epic_android_sync_platform_id: int | None
    epic_ios_sync_platform_id: int | None


class UpdateSteamIdRequest(CamelModel):
    steam_id_64: str | None


class UpdateSyncPlatformRequest(CamelModel):
    platform_id: int | None


class SteamEntryResponse(CamelModel):
    steam_app_id: int
    steam_name: str
    steam_playtime_minutes: int
    steam_last_played_at: datetime | None
    status: str
    game_id: int | None
    game_name: str | None
    game_slug: str | None
    game_cover_url: str | None
    vgt_playtime_minutes: int | None
    # The matched game's parent (if any) — lets the Steam Sync page nest a DLC/expansion/
    # pack row under its parent's row instead of listing it flat.
    parent_game_id: int | None


class SyncSteamEntriesRequest(CamelModel):
    steam_app_ids: list[int]


class RelinkSteamEntryRequest(CamelModel):
    game_id: int


class SyncResultFailure(CamelModel):
    steam_app_id: int
    error: str


class SyncResultResponse(CamelModel):
    synced: int
    failed: int
    failures: list[SyncResultFailure]


class IgnoreResultResponse(CamelModel):
    ignored: int
    failed: int
    failures: list[SyncResultFailure]


class ImportResetResponse(CamelModel):
    # How many sync entries were deleted for that store. For Steam this counts
    # library + wishlist entries together (see import_reset_service).
    cleared: int


class SteamStoreDetailsResponse(CamelModel):
    name: str
    summary: str | None
    cover_url: str | None


class SteamWishlistEntryResponse(CamelModel):
    steam_app_id: int
    steam_name: str
    wishlist_added_at: datetime | None
    status: str
    game_id: int | None
    game_name: str | None
    game_slug: str | None
    game_cover_url: str | None
    parent_game_id: int | None


class GogStatusResponse(CamelModel):
    configured: bool
    username: str | None
    authorize_url: str


class GogConnectRequest(CamelModel):
    redirect_url: str


class GogEntryResponse(CamelModel):
    gog_product_id: int
    gog_name: str
    status: str
    game_id: int | None
    game_name: str | None
    game_slug: str | None
    game_cover_url: str | None
    # The matched game's parent (if any) — lets the GOG Sync page nest a DLC/expansion/
    # pack row under its parent's row instead of listing it flat.
    parent_game_id: int | None


class SyncGogEntriesRequest(CamelModel):
    gog_product_ids: list[int]


class GogWishlistEntryResponse(CamelModel):
    gog_product_id: int
    gog_name: str
    status: str
    game_id: int | None
    game_name: str | None
    game_slug: str | None
    game_cover_url: str | None
    # The matched game's parent (if any) — lets the GOG Sync page nest a DLC/expansion/
    # pack row under its parent's row instead of listing it flat.
    parent_game_id: int | None


class RelinkGogEntryRequest(CamelModel):
    game_id: int


class GogSyncResultFailure(CamelModel):
    gog_product_id: int
    error: str


class GogSyncResultResponse(CamelModel):
    synced: int
    failed: int
    failures: list[GogSyncResultFailure]


class GogIgnoreResultResponse(CamelModel):
    ignored: int
    failed: int
    failures: list[GogSyncResultFailure]


class GogStoreDetailsResponse(CamelModel):
    name: str
    summary: str | None
    cover_url: str | None


class EpicStatusResponse(CamelModel):
    connected: bool
    display_name: str | None
    # Epic's sign-in page, opened in a popup by the Integrations page.
    login_url: str


class EpicConnectRequest(CamelModel):
    # What Epic's page showed after signing in: its JSON, or just the authorization code.
    pasted: str = Field(min_length=1, max_length=8192)


class EpicEntryResponse(CamelModel):
    epic_catalog_item_id: str
    epic_name: str
    status: str
    game_id: int | None
    game_name: str | None
    game_slug: str | None
    game_cover_url: str | None
    # The catalog's box art, shown until the entry is matched.
    epic_cover_url: str | None
    # The platform the row will land on when synced: the platform the catalog tags
    # decided, else the platform picked for Epic Store Sync.
    platform_name: str | None


class SyncEpicEntriesRequest(CamelModel):
    epic_catalog_item_ids: list[str] = Field(max_length=5000)


class EpicResultFailure(CamelModel):
    epic_catalog_item_id: str
    error: str


class EpicSyncResultResponse(CamelModel):
    synced: int
    failed: int
    failures: list[EpicResultFailure]


class EpicIgnoreResultResponse(CamelModel):
    ignored: int
    failed: int
    failures: list[EpicResultFailure]


class GogInstallerFileResponse(CamelModel):
    id: str
    size: int
    # NAS download state for this file: not_downloaded / queued / downloading /
    # completed / failed. A completed file downloads to the device from the NAS
    # through the file route; anything else goes through the queue first.
    download_state: str
    downloaded_bytes: int
    download_error: str | None
    # The file's name on the NAS, once the download has started (from the CDN
    # URL or the Content-Disposition header) — the installers dialog shows it
    # per part; None while nothing has been queued yet.
    filename: str | None


class GogInstallerResponse(CamelModel):
    id: str
    os: str
    language: str
    version: str | None
    total_size: int
    files: list[GogInstallerFileResponse]


class GogInstallerGroupResponse(CamelModel):
    product_id: int
    title: str
    installers: list[GogInstallerResponse]


class GogUploadedInstallerFileResponse(CamelModel):
    # An installer the user uploaded themselves for a DRM-Free copy — already on
    # the NAS, so it downloads straight to the device with no queue step.
    file_id: str
    filename: str | None
    size: int


class GogInstallersResponse(CamelModel):
    game_id: int
    gog_product_id: int | None
    groups: list[GogInstallerGroupResponse]
    uploaded_files: list[GogUploadedInstallerFileResponse] = []


class GogQueueDownloadRequest(CamelModel):
    installer_id: str
    file_id: str


class GogDownloadInstallerRequest(CamelModel):
    product_id: int
    installer_id: str


class GogDownloadResponse(CamelModel):
    file_id: str
    status: str
    total_size: int
    downloaded_bytes: int
    filename: str | None
    error: str | None


class GogDownloadLinkResponse(CamelModel):
    # A short-lived tokenized URL the browser navigates to directly — the file can
    # be many GB, so it streams to disk instead of passing through a script.
    url: str


class PlayniteConfigRequest(CamelModel):
    # All optional — None clears the stored value. An empty password string also clears
    # it; None leaves the existing password untouched.
    smb_path: str | None = None
    smb_username: str | None = None
    smb_password: str | None = None


class PlayniteConfigResponse(CamelModel):
    smb_path: str | None
    smb_username: str | None
    # Never expose the actual password — only whether one is stored.
    has_password: bool


class PlayniteEntryResponse(CamelModel):
    playnite_id: str
    playnite_name: str
    playnite_platform: str | None
    playtime_minutes: int
    playnite_tags: str | None
    status: str
    game_id: int | None
    game_name: str | None
    dismissed: bool


class PlayniteScanResponse(CamelModel):
    scanned: int
    new_count: int


class PlayniteSyncRequest(CamelModel):
    playnite_ids: list[str]


class PlayniteSyncFailure(CamelModel):
    playnite_id: str
    error: str


class PlayniteSyncResultResponse(CamelModel):
    synced: int
    failed: int
    failures: list[PlayniteSyncFailure]


class PlayniteTestRequest(CamelModel):
    smb_path: str | None = None
    smb_username: str | None = None
    smb_password: str | None = None


class PlayniteTestResponse(CamelModel):
    ok: bool
    message: str
