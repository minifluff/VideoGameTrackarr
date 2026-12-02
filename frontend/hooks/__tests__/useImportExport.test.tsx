import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RestoreStatus } from "../../api/types";
import { useRestoreStatus } from "../useImportExport";

const idleStatus: RestoreStatus = {
  status: "idle",
  startedAt: null,
  finishedAt: null,
  result: null,
  error: null,
};

const runningStatus: RestoreStatus = { ...idleStatus, status: "running" };

const mockFetchRestoreStatus = vi.fn<() => Promise<RestoreStatus>>();

vi.mock("../../api/importExport", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../api/importExport")>();
  return { ...actual, fetchRestoreStatus: () => mockFetchRestoreStatus() };
});

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });
  const Wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  Wrapper.displayName = "QueryClientWrapper";
  return Wrapper;
}

describe("useRestoreStatus", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mockFetchRestoreStatus.mockResolvedValue(idleStatus);
  });

  afterEach(() => {
    // Restore the prototype getter (a defineProperty stub below hides it).
    delete (document as unknown as Record<string, unknown>).visibilityState;
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("backs the idle poll off to 5 minutes", async () => {
    renderHook(() => useRestoreStatus(), { wrapper: createWrapper() });

    // The query fires on mount, synchronously.
    expect(mockFetchRestoreStatus).toHaveBeenCalledTimes(1);
    // Flush the fetch promise so the idle status lands and the interval settles.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    // No refetch before the 5-minute idle interval elapses.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4 * 60 * 1000);
    });
    expect(mockFetchRestoreStatus).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60 * 1000);
    });
    expect(mockFetchRestoreStatus).toHaveBeenCalledTimes(2);
  });

  it("keeps the 3-second poll while a restore is running", async () => {
    mockFetchRestoreStatus.mockResolvedValue(runningStatus);
    renderHook(() => useRestoreStatus(), { wrapper: createWrapper() });

    expect(mockFetchRestoreStatus).toHaveBeenCalledTimes(1);
    // Flush the fetch promise so the running status lands and the interval
    // recomputes to 3s instead of 5 minutes.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3000);
    });
    expect(mockFetchRestoreStatus).toHaveBeenCalledTimes(2);
  });

  it("does not poll while the tab is hidden", async () => {
    renderHook(() => useRestoreStatus(), { wrapper: createWrapper() });

    expect(mockFetchRestoreStatus).toHaveBeenCalledTimes(1);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });

    // React Query only fetches on an interval tick while the document is
    // focused — with the tab hidden the 5-minute ticks are skipped.
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000);
    });
    expect(mockFetchRestoreStatus).toHaveBeenCalledTimes(1);

    // Visible again: the next tick fetches.
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5 * 60 * 1000);
    });
    expect(mockFetchRestoreStatus).toHaveBeenCalledTimes(2);
  });
});
