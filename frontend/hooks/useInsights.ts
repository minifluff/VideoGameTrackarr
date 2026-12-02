import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getAttentionCounts,
  ignoreDuplicateLibraryItems,
  listAccessoriesWithoutOwnedHardware,
  listDuplicateLibraryItems,
  listIgnoredDuplicateLibraryItems,
  listMissingAddons,
  listOnSale,
  unignoreDuplicateLibraryItems,
} from "../api/insights";
import type { GameListFilters } from "../api/games";
import type { IgnoreDuplicateGroupRequest } from "../api/types";

// The four attention tiles' counts only (InsightsPage and DashboardPage
// render just the numbers) — a light query instead of the four full lists.
export function useAttentionCounts() {
  return useQuery({
    queryKey: ["insights", "attention-counts"],
    queryFn: getAttentionCounts,
  });
}

export function useDuplicateLibraryItems() {
  return useQuery({
    queryKey: ["insights", "duplicate-library-items"],
    queryFn: listDuplicateLibraryItems,
  });
}

export function useIgnoredDuplicateLibraryItems(enabled: boolean) {
  return useQuery({
    queryKey: ["insights", "duplicate-library-items", "ignored"],
    queryFn: listIgnoredDuplicateLibraryItems,
    enabled,
  });
}

function useInvalidateDuplicateLibraryItems() {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: ["insights", "duplicate-library-items"] });
    // Ignoring/unignoring a duplicate group changes the duplicates tile's count too.
    void queryClient.invalidateQueries({ queryKey: ["insights", "attention-counts"] });
  };
}

export function useIgnoreDuplicateLibraryItems() {
  const invalidate = useInvalidateDuplicateLibraryItems();
  return useMutation({
    mutationFn: (payload: IgnoreDuplicateGroupRequest) => ignoreDuplicateLibraryItems(payload),
    onSuccess: invalidate,
  });
}

export function useUnignoreDuplicateLibraryItems() {
  const invalidate = useInvalidateDuplicateLibraryItems();
  return useMutation({
    mutationFn: (ignoredId: number) => unignoreDuplicateLibraryItems(ignoredId),
    onSuccess: invalidate,
  });
}

export function useMissingAddons(filters: GameListFilters = {}) {
  return useQuery({
    queryKey: ["insights", "missing-addons", filters],
    queryFn: ({ signal }) => listMissingAddons(filters, signal),
  });
}

export function useAccessoriesWithoutOwnedHardware() {
  return useQuery({
    queryKey: ["insights", "accessories-without-owned-hardware"],
    queryFn: listAccessoriesWithoutOwnedHardware,
  });
}

export function useOnSale() {
  return useQuery({ queryKey: ["insights", "on-sale"], queryFn: listOnSale });
}
