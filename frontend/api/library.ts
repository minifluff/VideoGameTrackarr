import { apiClient } from "./client";
import { progressHandler } from "./uploadProgress";
// integrations.ts imports progressHandler from here; it lives in uploadProgress now.
export { progressHandler } from "./uploadProgress";
import type {
  BiosSystem,
  EmulationConfig,
  EmulatorSession,
  LibraryItem,
  LibraryItemInput,
  LibraryListItem,
  LibraryStatus,
  SaveState,
} from "./types";

export interface CopyValues {
  purchasedFrom: string[];
  locations: string[];
  // Who copies, devices and accessories were loaned, sold or traded to: the To box's suggestions.
  whereaboutsTo: string[];
}

export async function listCopyValues(): Promise<CopyValues> {
  const response = await apiClient.get<CopyValues>("/api/copy-values");
  return response.data;
}

export async function listLibraryItems(gameId: number, status?: LibraryStatus): Promise<LibraryItem[]> {
  const response = await apiClient.get<LibraryItem[]>(`/api/games/${gameId}/library`, {
    params: status ? { status } : undefined,
  });
  return response.data;
}

export async function addLibraryItem(gameId: number, input: LibraryItemInput): Promise<LibraryItem> {
  const response = await apiClient.post<LibraryItem>(`/api/games/${gameId}/library`, input);
  return response.data;
}

export async function updateLibraryItem(
  itemId: number,
  input: Partial<LibraryItemInput>
): Promise<LibraryItem> {
  const response = await apiClient.put<LibraryItem>(`/api/library/${itemId}`, input);
  return response.data;
}

export async function deleteLibraryItem(itemId: number): Promise<void> {
  await apiClient.delete(`/api/library/${itemId}`);
}

// Deletes many library items at once (List page bulk delete). The backend
// validates every id before deleting, so a bad id fails the whole call.
export async function bulkDeleteLibraryItems(itemIds: number[]): Promise<{ deleted: number }> {
  let deleted = 0;
  for (const batch of chunkIds(itemIds)) {
    const response = await apiClient.post<{ deleted: number }>("/api/library/bulk-delete", {
      item_ids: batch,
    });
    deleted += response.data.deleted;
  }
  return { deleted };
}

export type BulkLibraryField =
  | "format"
  | "platform"
  | "region"
  | "status"
  | "edition"
  | "notes"
  | "game"
  | "digital_storefront"
  | "acquired_at";

// The backend caps item_ids at 1000 per bulk call, so a Select-all on a big
// library is sent in batches and the counts summed.
const BULK_BATCH_SIZE = 1000;

function chunkIds(itemIds: number[]): number[][] {
  const chunks: number[][] = [];
  for (let i = 0; i < itemIds.length; i += BULK_BATCH_SIZE) {
    chunks.push(itemIds.slice(i, i + BULK_BATCH_SIZE));
  }
  return chunks;
}

// Sets ONE field on many library items at once (List page bulk edit). The
// backend validates every id before writing, so a bad id fails the whole call.
export async function bulkUpdateLibraryItems(
  itemIds: number[],
  field: BulkLibraryField,
  value: string | number | null
): Promise<{ updated: number }> {
  let updated = 0;
  for (const batch of chunkIds(itemIds)) {
    const response = await apiClient.post<{ updated: number }>("/api/library/bulk-update", {
      item_ids: batch,
      field,
      value,
    });
    updated += response.data.updated;
  }
  return { updated };
}

// Overwrites every owned copy's acquired date with its parent game's Date
// Added (hidden settings page). Returns how many copies were updated.
export async function syncAcquiredDates(): Promise<{ updated: number }> {
  const response = await apiClient.post<{ updated: number }>(
    "/api/library/sync-acquired-dates"
  );
  return response.data;
}

// Adds one more ROM to a copy (a copy can hold several, e.g. regions or revisions).
export async function addRom(
  itemId: number,
  file: File,
  label: string | null,
  onProgress?: (fraction: number) => void
): Promise<LibraryItem> {
  const form = new FormData();
  form.append("file", file);
  if (label) form.append("label", label);
  const response = await apiClient.post<LibraryItem>(`/api/library/${itemId}/roms`, form, progressHandler(onProgress));
  return response.data;
}

// Swaps a ROM's file, keeping its label; the backend deletes that ROM's saves.
export async function replaceRom(
  romId: number,
  file: File,
  onProgress?: (fraction: number) => void
): Promise<LibraryItem> {
  const form = new FormData();
  form.append("file", file);
  const response = await apiClient.put<LibraryItem>(`/api/roms/${romId}`, form, progressHandler(onProgress));
  return response.data;
}

export async function updateRomLabel(romId: number, label: string | null): Promise<LibraryItem> {
  const response = await apiClient.patch<LibraryItem>(`/api/roms/${romId}`, { label });
  return response.data;
}

// A short-lived signed link to the ROM's original file (served as an attachment).
export async function createRomDownloadLink(romId: number): Promise<string> {
  const response = await apiClient.post<{ url: string }>(`/api/roms/${romId}/download-link`);
  return response.data.url;
}

export async function deleteRom(romId: number): Promise<void> {
  await apiClient.delete(`/api/roms/${romId}`);
}

export async function listBiosSystems(): Promise<BiosSystem[]> {
  const response = await apiClient.get<BiosSystem[]>("/api/emulation/bios");
  return response.data;
}

export async function uploadBios(system: string, file: File): Promise<BiosSystem> {
  const form = new FormData();
  form.append("file", file);
  const response = await apiClient.post<BiosSystem>(`/api/emulation/bios/${encodeURIComponent(system)}`, form);
  return response.data;
}

export async function deleteBios(biosId: number): Promise<void> {
  await apiClient.delete(`/api/emulation/bios/${biosId}`);
}

export async function createPlaySession(romId: number): Promise<EmulatorSession> {
  const response = await apiClient.post<EmulatorSession>(`/api/roms/${romId}/play-session`);
  return response.data;
}

export async function getEmulationConfig(): Promise<EmulationConfig> {
  const response = await apiClient.get<EmulationConfig>("/api/emulation");
  return response.data;
}

// --- Save states + in-game saves (called by the page hosting the player, not the iframe) ---

export async function listSaveStates(romId: number): Promise<SaveState[]> {
  const response = await apiClient.get<SaveState[]>(`/api/roms/${romId}/states`);
  return response.data;
}

export async function createSaveState(romId: number, state: Blob, screenshot?: Blob | null): Promise<SaveState> {
  const form = new FormData();
  form.append("state", state, "game.state");
  if (screenshot) {
    form.append("screenshot", screenshot, "screenshot");
  }
  const response = await apiClient.post<SaveState>(`/api/roms/${romId}/states`, form);
  return response.data;
}

export async function deleteSaveState(romId: number, stateId: number): Promise<void> {
  await apiClient.delete(`/api/roms/${romId}/states/${stateId}`);
}

export async function getSaveStateData(romId: number, stateId: number): Promise<ArrayBuffer> {
  const response = await apiClient.get<ArrayBuffer>(`/api/roms/${romId}/states/${stateId}/data`, {
    responseType: "arraybuffer",
  });
  return response.data;
}

export function saveStateScreenshotPath(romId: number, stateId: number): string {
  return `/api/roms/${romId}/states/${stateId}/screenshot`;
}

// null when the ROM has no in-game save yet (404), rather than throwing.
export async function getInGameSave(romId: number): Promise<ArrayBuffer | null> {
  const response = await apiClient.get<ArrayBuffer>(`/api/roms/${romId}/sram`, {
    responseType: "arraybuffer",
    validateStatus: (status) => status === 200 || status === 404,
  });
  return response.status === 404 ? null : response.data;
}

export async function putInGameSave(romId: number, save: Blob): Promise<void> {
  const form = new FormData();
  form.append("save", save, "game.sav");
  await apiClient.put(`/api/roms/${romId}/sram`, form);
}

export async function moveLibraryItem(itemId: number, targetGameId: number): Promise<LibraryItem> {
  const { data } = await apiClient.post<LibraryItem>(`/api/library/${itemId}/move`, {
    target_game_id: targetGameId,
  });
  return data;
}

export async function splitLibraryItem(itemId: number, newGameName: string): Promise<LibraryItem> {
  const { data } = await apiClient.post<LibraryItem>(`/api/library/${itemId}/split`, {
    new_game_name: newGameName,
  });
  return data;
}

export async function listAllLibraryItems(): Promise<LibraryListItem[]> {
  const response = await apiClient.get<LibraryListItem[]>("/api/library/items");
  return response.data;
}
