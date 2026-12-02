import { apiClient } from "./client";
import { progressHandler } from "./library";

export interface IntegrationsStatus {
  igdbConfigured: boolean;
  steamApiKeyConfigured: boolean;
  steamId64: string | null;
  steamSyncPlatformId: number | null;
  gogConfigured: boolean;
  gogUsername: string | null;
  gogSyncPlatformId: number | null;
  epicConnected: boolean;
  epicDisplayName: string | null;
  epicSyncPlatformId: number | null;
  epicAndroidSyncPlatformId: number | null;
  epicIosSyncPlatformId: number | null;
  itadConfigured: boolean;
  itadCountry: string;
  platpricesConfigured: boolean;
  platpricesRegion: string;
  nintendoCountry: string;
  retroachievementsConfigured: boolean;
  retroachievementsUsername: string | null;
}

export async function getIntegrationsStatus(): Promise<IntegrationsStatus> {
  const response = await apiClient.get<IntegrationsStatus>("/api/integrations");
  return response.data;
}

export async function updateSteamId(steamId64: string | null): Promise<IntegrationsStatus> {
  const response = await apiClient.put<IntegrationsStatus>("/api/integrations/steam", {
    steamId64,
  });
  return response.data;
}

export async function updateSyncPlatform(
  store: "steam" | "gog" | "epic",
  platformId: number | null
): Promise<IntegrationsStatus> {
  const response = await apiClient.put<IntegrationsStatus>(
    `/api/integrations/${store}/sync-platform`,
    { platformId }
  );
  return response.data;
}

export async function updateEpicMobileSyncPlatform(
  kind: "android" | "ios",
  platformId: number | null
): Promise<IntegrationsStatus> {
  const response = await apiClient.put<IntegrationsStatus>(
    `/api/integrations/epic/sync-platform/${kind}`,
    { platformId }
  );
  return response.data;
}

export type SteamEntryStatus = "no_match" | "new" | "update_available" | "up_to_date" | "ignored";

export interface SteamEntry {
  steamAppId: number;
  steamName: string;
  steamPlaytimeMinutes: number;
  steamLastPlayedAt: string | null;
  status: SteamEntryStatus;
  gameId: number | null;
  gameName: string | null;
  gameSlug: string | null;
  gameCoverUrl: string | null;
  vgtPlaytimeMinutes: number | null;
  // The matched game's parent (if any) — lets the Steam Sync page nest a DLC/expansion/pack
  // row under its parent's row instead of listing it flat.
  parentGameId: number | null;
}

export type SteamWishlistEntryStatus = "no_match" | "new" | "already_wishlisted" | "ignored";

export interface SteamWishlistEntry {
  steamAppId: number;
  steamName: string;
  wishlistAddedAt: string | null;
  status: SteamWishlistEntryStatus;
  gameId: number | null;
  gameName: string | null;
  gameSlug: string | null;
  gameCoverUrl: string | null;
  parentGameId: number | null;
}

export interface SyncResult {
  synced: number;
  failed: number;
  failures: { steamAppId: number; error: string }[];
}

export interface IgnoreResult {
  ignored: number;
  failed: number;
  failures: { steamAppId: number; error: string }[];
}

export interface SteamStoreDetails {
  name: string;
  summary: string | null;
  coverUrl: string | null;
}

export async function getSteamEntries(): Promise<SteamEntry[]> {
  const response = await apiClient.get<SteamEntry[]>("/api/integrations/steam/entries");
  return response.data;
}

export async function syncSteamEntries(steamAppIds: number[]): Promise<SyncResult> {
  const response = await apiClient.post<SyncResult>("/api/integrations/steam/sync", {
    steamAppIds,
  });
  return response.data;
}

export async function ignoreSteamEntries(steamAppIds: number[]): Promise<IgnoreResult> {
  const response = await apiClient.post<IgnoreResult>("/api/integrations/steam/ignore", {
    steamAppIds,
  });
  return response.data;
}

export async function ignoreSteamEntry(steamAppId: number): Promise<SteamEntry> {
  const response = await apiClient.post<SteamEntry>(`/api/integrations/steam/${steamAppId}/ignore`);
  return response.data;
}

export async function unignoreSteamEntry(steamAppId: number): Promise<SteamEntry> {
  const response = await apiClient.post<SteamEntry>(`/api/integrations/steam/${steamAppId}/unignore`);
  return response.data;
}

export async function relinkSteamEntry(steamAppId: number, gameId: number): Promise<SteamEntry> {
  const response = await apiClient.post<SteamEntry>(`/api/integrations/steam/${steamAppId}/relink`, {
    gameId,
  });
  return response.data;
}

export async function unlinkSteamEntry(steamAppId: number): Promise<SteamEntry> {
  const response = await apiClient.post<SteamEntry>(`/api/integrations/steam/${steamAppId}/unlink`);
  return response.data;
}

export async function getSteamStoreDetails(steamAppId: number): Promise<SteamStoreDetails> {
  const response = await apiClient.get<SteamStoreDetails>(
    `/api/integrations/steam/${steamAppId}/store-details`
  );
  return response.data;
}

export async function getSteamWishlistEntries(): Promise<SteamWishlistEntry[]> {
  const response = await apiClient.get<SteamWishlistEntry[]>("/api/integrations/steam/wishlist/entries");
  return response.data;
}

export async function syncSteamWishlistEntries(steamAppIds: number[]): Promise<SyncResult> {
  const response = await apiClient.post<SyncResult>("/api/integrations/steam/wishlist/sync", {
    steamAppIds,
  });
  return response.data;
}

export async function ignoreSteamWishlistEntries(steamAppIds: number[]): Promise<IgnoreResult> {
  const response = await apiClient.post<IgnoreResult>("/api/integrations/steam/wishlist/ignore", {
    steamAppIds,
  });
  return response.data;
}

export async function ignoreSteamWishlistEntry(steamAppId: number): Promise<SteamWishlistEntry> {
  const response = await apiClient.post<SteamWishlistEntry>(
    `/api/integrations/steam/wishlist/${steamAppId}/ignore`
  );
  return response.data;
}

export async function unignoreSteamWishlistEntry(steamAppId: number): Promise<SteamWishlistEntry> {
  const response = await apiClient.post<SteamWishlistEntry>(
    `/api/integrations/steam/wishlist/${steamAppId}/unignore`
  );
  return response.data;
}

export async function relinkSteamWishlistEntry(
  steamAppId: number,
  gameId: number
): Promise<SteamWishlistEntry> {
  const response = await apiClient.post<SteamWishlistEntry>(
    `/api/integrations/steam/wishlist/${steamAppId}/relink`,
    { gameId }
  );
  return response.data;
}

export async function unlinkSteamWishlistEntry(steamAppId: number): Promise<SteamWishlistEntry> {
  const response = await apiClient.post<SteamWishlistEntry>(
    `/api/integrations/steam/wishlist/${steamAppId}/unlink`
  );
  return response.data;
}

export type GogEntryStatus = "no_match" | "new" | "up_to_date" | "ignored";

export interface GogEntry {
  gogProductId: number;
  gogName: string;
  status: GogEntryStatus;
  gameId: number | null;
  gameName: string | null;
  gameSlug: string | null;
  gameCoverUrl: string | null;
  parentGameId: number | null;
}

export interface GogStatus {
  configured: boolean;
  username: string | null;
  authorizeUrl: string;
}

export type GogWishlistEntryStatus = "no_match" | "new" | "already_wishlisted" | "ignored";

export interface GogWishlistEntry {
  gogProductId: number;
  gogName: string;
  status: GogWishlistEntryStatus;
  gameId: number | null;
  gameName: string | null;
  gameSlug: string | null;
  gameCoverUrl: string | null;
  parentGameId: number | null;
}

export interface GogSyncResult {
  synced: number;
  failed: number;
  failures: { gogProductId: number; error: string }[];
}

export interface GogIgnoreResult {
  ignored: number;
  failed: number;
  failures: { gogProductId: number; error: string }[];
}

export type GogDownloadState = "not_downloaded" | "queued" | "downloading" | "completed" | "failed";

export interface GogInstallerFile {
  id: string;
  size: number;
  downloadState: GogDownloadState;
  downloadedBytes: number;
  downloadError: string | null;
  // The file's name on the NAS, once the download has started; null while
  // nothing has been queued yet.
  filename: string | null;
}

export interface GogInstaller {
  id: string;
  os: string;
  language: string;
  version: string | null;
  totalSize: number;
  files: GogInstallerFile[];
}

export interface GogInstallerGroup {
  productId: number;
  title: string;
  installers: GogInstaller[];
}

export interface GogUploadedInstallerFile {
  fileId: string;
  filename: string | null;
  size: number;
}

export interface GogInstallers {
  gameId: number;
  gogProductId: number | null;
  groups: GogInstallerGroup[];
  uploadedFiles: GogUploadedInstallerFile[];
}

export interface GogDownload {
  fileId: string;
  status: string;
  totalSize: number;
  downloadedBytes: number;
  filename: string | null;
  error: string | null;
}

export async function getGogStatus(): Promise<GogStatus> {
  const response = await apiClient.get<GogStatus>("/api/integrations/gog/status");
  return response.data;
}

export async function connectGog(redirectUrl: string): Promise<GogStatus> {
  const response = await apiClient.post<GogStatus>("/api/integrations/gog/connect", {
    redirectUrl,
  });
  return response.data;
}

export async function disconnectGog(): Promise<GogStatus> {
  const response = await apiClient.post<GogStatus>("/api/integrations/gog/disconnect");
  return response.data;
}

export async function getGogEntries(): Promise<GogEntry[]> {
  const response = await apiClient.get<GogEntry[]>("/api/integrations/gog/entries");
  return response.data;
}

export async function syncGogEntries(gogProductIds: number[]): Promise<GogSyncResult> {
  const response = await apiClient.post<GogSyncResult>("/api/integrations/gog/sync", {
    gogProductIds,
  });
  return response.data;
}

export async function ignoreGogEntries(gogProductIds: number[]): Promise<GogIgnoreResult> {
  const response = await apiClient.post<GogIgnoreResult>("/api/integrations/gog/ignore", {
    gogProductIds,
  });
  return response.data;
}

export async function ignoreGogEntry(gogProductId: number): Promise<GogEntry> {
  const response = await apiClient.post<GogEntry>(`/api/integrations/gog/${gogProductId}/ignore`);
  return response.data;
}

export async function unignoreGogEntry(gogProductId: number): Promise<GogEntry> {
  const response = await apiClient.post<GogEntry>(`/api/integrations/gog/${gogProductId}/unignore`);
  return response.data;
}

export async function relinkGogEntry(gogProductId: number, gameId: number): Promise<GogEntry> {
  const response = await apiClient.post<GogEntry>(`/api/integrations/gog/${gogProductId}/relink`, {
    gameId,
  });
  return response.data;
}

export async function unlinkGogEntry(gogProductId: number): Promise<GogEntry> {
  const response = await apiClient.post<GogEntry>(`/api/integrations/gog/${gogProductId}/unlink`);
  return response.data;
}

export async function getGogWishlistEntries(): Promise<GogWishlistEntry[]> {
  const response = await apiClient.get<GogWishlistEntry[]>("/api/integrations/gog/wishlist/entries");
  return response.data;
}

export async function syncGogWishlistEntries(gogProductIds: number[]): Promise<GogSyncResult> {
  const response = await apiClient.post<GogSyncResult>("/api/integrations/gog/wishlist/sync", {
    gogProductIds,
  });
  return response.data;
}

export async function ignoreGogWishlistEntries(gogProductIds: number[]): Promise<GogIgnoreResult> {
  const response = await apiClient.post<GogIgnoreResult>("/api/integrations/gog/wishlist/ignore", {
    gogProductIds,
  });
  return response.data;
}

export async function ignoreGogWishlistEntry(gogProductId: number): Promise<GogWishlistEntry> {
  const response = await apiClient.post<GogWishlistEntry>(
    `/api/integrations/gog/wishlist/${gogProductId}/ignore`
  );
  return response.data;
}

export async function unignoreGogWishlistEntry(gogProductId: number): Promise<GogWishlistEntry> {
  const response = await apiClient.post<GogWishlistEntry>(
    `/api/integrations/gog/wishlist/${gogProductId}/unignore`
  );
  return response.data;
}

export async function relinkGogWishlistEntry(
  gogProductId: number,
  gameId: number
): Promise<GogWishlistEntry> {
  const response = await apiClient.post<GogWishlistEntry>(
    `/api/integrations/gog/wishlist/${gogProductId}/relink`,
    { gameId }
  );
  return response.data;
}

export async function unlinkGogWishlistEntry(gogProductId: number): Promise<GogWishlistEntry> {
  const response = await apiClient.post<GogWishlistEntry>(
    `/api/integrations/gog/wishlist/${gogProductId}/unlink`
  );
  return response.data;
}

export async function getGogInstallers(gameId: number): Promise<GogInstallers> {
  const response = await apiClient.get<GogInstallers>(
    `/api/integrations/gog/games/${gameId}/installers`
  );
  return response.data;
}

export async function queueGogInstallerDownload(
  gameId: number,
  installerId: string,
  fileId: string
): Promise<GogDownload> {
  const response = await apiClient.post<GogDownload>(
    `/api/integrations/gog/games/${gameId}/installers/queue`,
    { installerId, fileId }
  );
  return response.data;
}

export async function downloadGogInstaller(
  gameId: number,
  productId: number,
  installerId: string
): Promise<GogInstallers> {
  const response = await apiClient.post<GogInstallers>(
    `/api/integrations/gog/games/${gameId}/installers/download`,
    { productId, installerId }
  );
  return response.data;
}

export async function getGogInstallerFileLink(gameId: number, fileId: string): Promise<string> {
  const response = await apiClient.post<{ url: string }>(
    `/api/integrations/gog/games/${gameId}/installers/${fileId}/file-link`
  );
  return response.data.url;
}

export async function uploadGogInstaller(
  gameId: number,
  file: File,
  onProgress?: (fraction: number) => void
): Promise<GogDownload> {
  const form = new FormData();
  form.append("file", file, file.name);
  const response = await apiClient.post<GogDownload>(
    `/api/integrations/gog/games/${gameId}/installers/upload`,
    form,
    progressHandler(onProgress)
  );
  return response.data;
}

export async function deleteGogInstaller(gameId: number, fileId: string): Promise<void> {
  await apiClient.delete(`/api/integrations/gog/games/${gameId}/installers/${fileId}`);
}

// --- Epic Store Sync ------------------------------------------------------------------------

export interface EpicStatus {
  connected: boolean;
  displayName: string | null;
  // Epic's sign-in page, opened in a popup from Settings → Integrations.
  loginUrl: string;
}

// Like GOG: no playtime to bring over, so no "update_available".
export type EpicEntryStatus = "no_match" | "new" | "up_to_date" | "ignored";

export interface EpicEntry {
  epicCatalogItemId: string;
  epicName: string;
  status: EpicEntryStatus;
  gameId: number | null;
  gameName: string | null;
  gameSlug: string | null;
  gameCoverUrl: string | null;
  // The catalog's box art, shown until the entry is matched.
  epicCoverUrl: string | null;
  // The platform the entry will land on: the stored platform's name when the
  // entry has one, else the resolved picked/default platform name. Always
  // populated by the server — the frontend never computes a default.
  platformName: string | null;
}

export interface EpicSyncResult {
  synced: number;
  failed: number;
  failures: { epicCatalogItemId: string; error: string }[];
}

export interface EpicIgnoreResult {
  ignored: number;
  failed: number;
  failures: { epicCatalogItemId: string; error: string }[];
}

const epicEntryUrl = (catalogItemId: string, action: string) =>
  `/api/integrations/epic/${encodeURIComponent(catalogItemId)}/${action}`;

export async function getEpicStatus(): Promise<EpicStatus> {
  const response = await apiClient.get<EpicStatus>("/api/integrations/epic");
  return response.data;
}

export async function connectEpic(pasted: string): Promise<EpicStatus> {
  const response = await apiClient.post<EpicStatus>("/api/integrations/epic/connect", { pasted });
  return response.data;
}

export async function disconnectEpic(): Promise<EpicStatus> {
  const response = await apiClient.post<EpicStatus>("/api/integrations/epic/disconnect");
  return response.data;
}

export async function getEpicEntries(): Promise<EpicEntry[]> {
  const response = await apiClient.get<EpicEntry[]>("/api/integrations/epic/entries");
  return response.data;
}

export async function syncEpicEntries(epicCatalogItemIds: string[]): Promise<EpicSyncResult> {
  const response = await apiClient.post<EpicSyncResult>("/api/integrations/epic/sync", {
    epicCatalogItemIds,
  });
  return response.data;
}

export async function ignoreEpicEntries(epicCatalogItemIds: string[]): Promise<EpicIgnoreResult> {
  const response = await apiClient.post<EpicIgnoreResult>("/api/integrations/epic/ignore", {
    epicCatalogItemIds,
  });
  return response.data;
}

export async function ignoreEpicEntry(catalogItemId: string): Promise<EpicEntry> {
  const response = await apiClient.post<EpicEntry>(epicEntryUrl(catalogItemId, "ignore"));
  return response.data;
}

export async function unignoreEpicEntry(catalogItemId: string): Promise<EpicEntry> {
  const response = await apiClient.post<EpicEntry>(epicEntryUrl(catalogItemId, "unignore"));
  return response.data;
}

export async function relinkEpicEntry(catalogItemId: string, gameId: number): Promise<EpicEntry> {
  const response = await apiClient.post<EpicEntry>(epicEntryUrl(catalogItemId, "relink"), {
    gameId,
  });
  return response.data;
}

export async function unlinkEpicEntry(catalogItemId: string): Promise<EpicEntry> {
  const response = await apiClient.post<EpicEntry>(epicEntryUrl(catalogItemId, "unlink"));
  return response.data;
}

// --- Per-store import reset (Hidden settings) ----------------------------------------
// Deletes one store's sync entries so its next import starts from scratch.
// The user's library games are never touched; Steam's reset also deletes its
// wishlist entries, which are part of the Steam import.
export interface ImportResetResult {
  cleared: number;
}

export async function resetSteamImport(): Promise<ImportResetResult> {
  const response = await apiClient.post<ImportResetResult>("/api/integrations/steam/reset-import");
  return response.data;
}

export async function resetGogImport(): Promise<ImportResetResult> {
  const response = await apiClient.post<ImportResetResult>("/api/integrations/gog/reset-import");
  return response.data;
}

export async function resetEpicImport(): Promise<ImportResetResult> {
  const response = await apiClient.post<ImportResetResult>("/api/integrations/epic/reset-import");
  return response.data;
}
