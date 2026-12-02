import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  connectEpic,
  connectGog,
  deleteGogInstaller,
  disconnectEpic,
  disconnectGog,
  downloadGogInstaller,
  getEpicEntries,
  getEpicStatus,
  getGogEntries,
  getGogInstallers,
  getGogInstallerFileLink,
  getGogStatus,
  getGogWishlistEntries,
  getIntegrationsStatus,
  getSteamEntries,
  getSteamWishlistEntries,
  ignoreEpicEntries,
  ignoreEpicEntry,
  ignoreGogEntries,
  ignoreGogEntry,
  ignoreGogWishlistEntries,
  ignoreGogWishlistEntry,
  ignoreSteamEntry,
  ignoreSteamEntries,
  queueGogInstallerDownload,
  relinkEpicEntry,
  resetEpicImport,
  resetGogImport,
  resetSteamImport,
  unignoreEpicEntry,
  unignoreGogEntry,
  unignoreGogWishlistEntry,
  unignoreSteamEntry,
  ignoreSteamWishlistEntry,
  ignoreSteamWishlistEntries,
  unignoreSteamWishlistEntry,
  relinkGogEntry,
  relinkGogWishlistEntry,
  relinkSteamEntry,
  relinkSteamWishlistEntry,
  syncEpicEntries,
  syncGogEntries,
  syncGogWishlistEntries,
  syncSteamEntries,
  syncSteamWishlistEntries,
  unlinkEpicEntry,
  unlinkGogEntry,
  unlinkGogWishlistEntry,
  unlinkSteamEntry,
  unlinkSteamWishlistEntry,
  updateEpicMobileSyncPlatform,
  updateSteamId,
  updateSyncPlatform,
  uploadGogInstaller,
} from "../api/integrations";
import type { EpicStatus, GogInstallers } from "../api/integrations";

export function useIntegrationsStatus() {
  return useQuery({ queryKey: ["integrations-status"], queryFn: getIntegrationsStatus });
}

export function useUpdateSteamId() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: updateSteamId,
    onSuccess: (status) => queryClient.setQueryData(["integrations-status"], status),
  });
}

export function useUpdateSyncPlatform(store: "steam" | "gog" | "epic") {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (platformId: number | null) => updateSyncPlatform(store, platformId),
    onSuccess: (status) => queryClient.setQueryData(["integrations-status"], status),
  });
}

export function useUpdateEpicMobileSyncPlatform(kind: "android" | "ios") {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (platformId: number | null) => updateEpicMobileSyncPlatform(kind, platformId),
    onSuccess: (status) => queryClient.setQueryData(["integrations-status"], status),
  });
}

export function useSteamEntries() {
  return useQuery({ queryKey: ["steam-entries"], queryFn: getSteamEntries });
}

export function useSyncSteamEntries() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: syncSteamEntries,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["steam-entries"] });
      queryClient.invalidateQueries({ queryKey: ["games"] });
    },
  });
}

export function useIgnoreSteamEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ignoreSteamEntry,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["steam-entries"] }),
  });
}

export function useIgnoreSteamEntries() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ignoreSteamEntries,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["steam-entries"] }),
  });
}

export function useUnignoreSteamEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: unignoreSteamEntry,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["steam-entries"] }),
  });
}

export function useRelinkSteamEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ steamAppId, gameId }: { steamAppId: number; gameId: number }) =>
      relinkSteamEntry(steamAppId, gameId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["steam-entries"] }),
  });
}

export function useUnlinkSteamEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: unlinkSteamEntry,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["steam-entries"] }),
  });
}

export function useSteamWishlistEntries() {
  return useQuery({ queryKey: ["steam-wishlist-entries"], queryFn: getSteamWishlistEntries });
}

export function useSyncSteamWishlistEntries() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: syncSteamWishlistEntries,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["steam-wishlist-entries"] });
      queryClient.invalidateQueries({ queryKey: ["games"] });
    },
  });
}

export function useIgnoreSteamWishlistEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ignoreSteamWishlistEntry,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["steam-wishlist-entries"] }),
  });
}

export function useIgnoreSteamWishlistEntries() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ignoreSteamWishlistEntries,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["steam-wishlist-entries"] }),
  });
}

export function useUnignoreSteamWishlistEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: unignoreSteamWishlistEntry,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["steam-wishlist-entries"] }),
  });
}

export function useRelinkSteamWishlistEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ steamAppId, gameId }: { steamAppId: number; gameId: number }) =>
      relinkSteamWishlistEntry(steamAppId, gameId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["steam-wishlist-entries"] }),
  });
}

export function useUnlinkSteamWishlistEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: unlinkSteamWishlistEntry,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["steam-wishlist-entries"] }),
  });
}

export function useGogStatus() {
  return useQuery({ queryKey: ["gog-status"], queryFn: getGogStatus });
}

export function useConnectGog() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: connectGog,
    onSuccess: (status) => {
      queryClient.setQueryData(["gog-status"], status);
      queryClient.invalidateQueries({ queryKey: ["integrations-status"] });
    },
  });
}

export function useDisconnectGog() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: disconnectGog,
    onSuccess: (status) => {
      queryClient.setQueryData(["gog-status"], status);
      queryClient.invalidateQueries({ queryKey: ["integrations-status"] });
    },
  });
}

export function useGogEntries() {
  return useQuery({ queryKey: ["gog-entries"], queryFn: getGogEntries });
}

export function useSyncGogEntries() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: syncGogEntries,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["gog-entries"] });
      queryClient.invalidateQueries({ queryKey: ["games"] });
    },
  });
}

export function useIgnoreGogEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ignoreGogEntry,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["gog-entries"] }),
  });
}

export function useIgnoreGogEntries() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ignoreGogEntries,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["gog-entries"] }),
  });
}

export function useUnignoreGogEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: unignoreGogEntry,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["gog-entries"] }),
  });
}

export function useRelinkGogEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ gogProductId, gameId }: { gogProductId: number; gameId: number }) =>
      relinkGogEntry(gogProductId, gameId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["gog-entries"] }),
  });
}

export function useUnlinkGogEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: unlinkGogEntry,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["gog-entries"] }),
  });
}

export function useGogWishlistEntries() {
  return useQuery({ queryKey: ["gog-wishlist-entries"], queryFn: getGogWishlistEntries });
}

export function useSyncGogWishlistEntries() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: syncGogWishlistEntries,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["gog-wishlist-entries"] });
      queryClient.invalidateQueries({ queryKey: ["games"] });
    },
  });
}

export function useIgnoreGogWishlistEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ignoreGogWishlistEntry,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["gog-wishlist-entries"] }),
  });
}

export function useIgnoreGogWishlistEntries() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ignoreGogWishlistEntries,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["gog-wishlist-entries"] }),
  });
}

export function useUnignoreGogWishlistEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: unignoreGogWishlistEntry,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["gog-wishlist-entries"] }),
  });
}

export function useRelinkGogWishlistEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ gogProductId, gameId }: { gogProductId: number; gameId: number }) =>
      relinkGogWishlistEntry(gogProductId, gameId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["gog-wishlist-entries"] }),
  });
}

export function useUnlinkGogWishlistEntry() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: unlinkGogWishlistEntry,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["gog-wishlist-entries"] }),
  });
}

export function useGogInstallers(gameId: number, enabled = true) {
  return useQuery({
    queryKey: ["gog-installers", gameId],
    queryFn: () => getGogInstallers(gameId),
    enabled,
    // While a file is queued or downloading on the NAS, poll every 3 s so the
    // progress bar moves; once everything settles, stop polling.
    refetchInterval: (query) =>
      query.state.data?.groups.some((group) =>
        group.installers.some((installer) =>
          installer.files.some(
            (file) => file.downloadState === "queued" || file.downloadState === "downloading"
          )
        )
      )
        ? 3000
        : false,
  });
}

export function useQueueGogInstallerDownload(gameId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ installerId, fileId }: { installerId: string; fileId: string }) =>
      queueGogInstallerDownload(gameId, installerId, fileId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["gog-installers", gameId] }),
  });
}

export function useDownloadGogInstaller(gameId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ productId, installerId }: { productId: number; installerId: string }) =>
      downloadGogInstaller(gameId, productId, installerId),
    onSuccess: (installers: GogInstallers) =>
      queryClient.setQueryData(["gog-installers", gameId], installers),
  });
}

export function useGogInstallerFileLink() {
  return useMutation({
    mutationFn: ({ gameId, fileId }: { gameId: number; fileId: string }) =>
      getGogInstallerFileLink(gameId, fileId),
  });
}

export function useUploadGogInstaller(gameId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ file, onProgress }: { file: File; onProgress?: (fraction: number) => void }) =>
      uploadGogInstaller(gameId, file, onProgress),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["gog-installers", gameId] }),
  });
}

export function useDeleteGogInstaller(gameId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (fileId: string) => deleteGogInstaller(gameId, fileId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["gog-installers", gameId] }),
  });
}

// --- Epic Store Sync ------------------------------------------------------------------------

export function useEpicStatus() {
  return useQuery({ queryKey: ["epic-status"], queryFn: getEpicStatus });
}

// Connecting or disconnecting changes both the Epic status and the Integrations summary.
function useEpicAccountMutation<TArgs>(mutationFn: (args: TArgs) => Promise<EpicStatus>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: (status) => {
      queryClient.setQueryData(["epic-status"], status);
      queryClient.invalidateQueries({ queryKey: ["integrations-status"] });
    },
  });
}

export function useConnectEpic() {
  return useEpicAccountMutation((pasted: string) => connectEpic(pasted));
}

export function useDisconnectEpic() {
  return useEpicAccountMutation<void>(() => disconnectEpic());
}

export function useEpicEntries() {
  return useQuery({ queryKey: ["epic-entries"], queryFn: getEpicEntries });
}

export function useSyncEpicEntries() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: syncEpicEntries,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["epic-entries"] });
      queryClient.invalidateQueries({ queryKey: ["games"] });
    },
  });
}

function useEpicEntriesMutation<TArgs, TResult>(mutationFn: (args: TArgs) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["epic-entries"] }),
  });
}

export function useIgnoreEpicEntry() {
  return useEpicEntriesMutation(ignoreEpicEntry);
}

export function useUnignoreEpicEntry() {
  return useEpicEntriesMutation(unignoreEpicEntry);
}

export function useIgnoreEpicEntries() {
  return useEpicEntriesMutation(ignoreEpicEntries);
}

export function useRelinkEpicEntry() {
  return useEpicEntriesMutation(
    ({ epicCatalogItemId, gameId }: { epicCatalogItemId: string; gameId: number }) =>
      relinkEpicEntry(epicCatalogItemId, gameId)
  );
}

export function useUnlinkEpicEntry() {
  return useEpicEntriesMutation(unlinkEpicEntry);
}

// --- Per-store import reset (Hidden settings) ----------------------------------------
// Each reset wipes one store's sync-entry cache; the sync pages refetch empty
// afterwards. Library games are untouched, so no "games" invalidation is needed.
export function useResetSteamImport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: resetSteamImport,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["steam-entries"] });
      queryClient.invalidateQueries({ queryKey: ["steam-wishlist-entries"] });
    },
  });
}

export function useResetGogImport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: resetGogImport,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["gog-entries"] });
      queryClient.invalidateQueries({ queryKey: ["gog-wishlist-entries"] });
    },
  });
}

export function useResetEpicImport() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: resetEpicImport,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["epic-entries"] }),
  });
}
