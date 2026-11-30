import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "@mui/material/styles";
import { MemoryRouter } from "react-router-dom";
import { toast } from "react-toastify";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SteamEntry, SteamWishlistEntry } from "../../api/integrations";
import { createM3Theme } from "../../theme/createM3Theme";
import SteamSyncPage from "../SteamSyncPage";

vi.mock("react-toastify", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), dismiss: vi.fn() },
}));

let ownedEntries: SteamEntry[] = [];
let wishlistEntries: SteamWishlistEntry[] = [];
let jobsList: import("../../api/types").JobSummary[] = [];
const syncOwned = vi.fn();
const ignoreOwnedBulk = vi.fn();
const ignoreWishlistBulk = vi.fn();
const unignoreOwned = vi.fn();
const unignoreWishlist = vi.fn();
const idleMutation = () => ({ mutateAsync: vi.fn(), isPending: false });
vi.mock("../../hooks/useIntegrations", () => ({
  useSteamEntries: () => ({ data: ownedEntries }),
  useSteamWishlistEntries: () => ({ data: wishlistEntries }),
  useSyncSteamEntries: () => ({ mutateAsync: syncOwned, isPending: false }),
  useSyncSteamWishlistEntries: () => idleMutation(),
  useIgnoreSteamEntry: () => idleMutation(),
  useIgnoreSteamEntries: () => ({ mutateAsync: ignoreOwnedBulk, isPending: false }),
  useIgnoreSteamWishlistEntry: () => idleMutation(),
  useIgnoreSteamWishlistEntries: () => ({ mutateAsync: ignoreWishlistBulk, isPending: false }),
  useUnignoreSteamEntry: () => ({ mutateAsync: unignoreOwned, isPending: false }),
  useUnignoreSteamWishlistEntry: () => ({ mutateAsync: unignoreWishlist, isPending: false }),
  useUnlinkSteamEntry: () => idleMutation(),
  useUnlinkSteamWishlistEntry: () => idleMutation(),
}));
// The real useInvalidateOnJobFinish stays in play (via importOriginal) so the
// import-finish refetch is genuinely wired; only the single-job status
// endpoint (the jobs list never contains the unlisted import jobs) and the
// run-job mutation are stubbed.
vi.mock("../../hooks/useJobs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../hooks/useJobs")>();
  return {
    ...actual,
    useJobsList: () => ({ data: [] }),
    useJobStatus: (jobId: string) => ({ data: jobsList.find((job) => job.id === jobId) }),
    useRunJob: () => idleMutation(),
  };
});
vi.mock("../RelinkSteamEntryDialog", () => ({ default: () => null }));

function entry(steamAppId: number, name: string, status: SteamEntry["status"]): SteamEntry {
  return {
    steamAppId,
    steamName: name,
    steamPlaytimeMinutes: 0,
    steamLastPlayedAt: null,
    status,
    gameId: status === "no_match" ? null : steamAppId,
    gameName: status === "no_match" ? null : name,
    gameSlug: null,
    gameCoverUrl: null,
    vgtPlaytimeMinutes: null,
    parentGameId: null,
  };
}

// 30 syncable entries (more than one 25-row page) plus 2 No catalog match entries.
function makeEntries(syncable: number): SteamEntry[] {
  const list = Array.from({ length: syncable }, (_, i) =>
    entry(1000 + i, `Game ${String(i + 1).padStart(2, "0")}`, "new")
  );
  return [...list, entry(1, "Zzz Unmatched A", "no_match"), entry(2, "Zzz Unmatched B", "no_match")];
}

function wishlistEntry(
  steamAppId: number,
  name: string,
  status: SteamWishlistEntry["status"]
): SteamWishlistEntry {
  return {
    steamAppId,
    steamName: name,
    wishlistAddedAt: null,
    status,
    gameId: status === "no_match" ? null : steamAppId,
    gameName: status === "no_match" ? null : name,
    gameSlug: null,
    gameCoverUrl: null,
    parentGameId: null,
  };
}

function renderPage(props: { hideHeading?: boolean } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  // A fresh element per render: rerendering with the identical element object
  // lets React bail out of the whole tree, so the page would never see the
  // changed jobs list.
  const buildElement = () => (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={createM3Theme("light", "normal")}>
        <MemoryRouter>
          <SteamSyncPage {...props} />
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>
  );
  const result = render(buildElement());
  return { ...result, queryClient, rerenderPage: () => result.rerender(buildElement()) };
}

const headerCheckbox = () => within(screen.getAllByRole("rowgroup")[0]).getByRole("checkbox");

// Each test renders a full 25-row MUI table (plus a dialog), which can pass the 5s default
// when the whole suite runs in parallel.
describe("SteamSyncPage select all", { timeout: 20_000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    syncOwned.mockResolvedValue({ synced: 30, failed: 0, failures: [] });
    ownedEntries = makeEntries(30);
    wishlistEntries = [];
  });

  it("offers to select every syncable entry once the page is selected, and syncs them all", async () => {
    renderPage();

    fireEvent.click(headerCheckbox());
    expect(screen.getByText("All 25 on this page are selected.")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Select all 30 games" }));
    expect(screen.getByText("All 30 games are selected.")).toBeInTheDocument();
    expect(screen.getByText("30 selected")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Sync selected" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Sync 30 entries?")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Sync" }));

    // Every syncable entry on every page, and none of the No catalog match ones.
    const ids = syncOwned.mock.calls[0][0] as number[];
    expect(ids).toHaveLength(30);
    expect(ids).not.toContain(1);
    expect(ids).not.toContain(2);
  });

  it("clears the whole selection from the link or by unticking the header checkbox", async () => {
    renderPage();

    fireEvent.click(headerCheckbox());
    fireEvent.click(screen.getByRole("button", { name: "Select all 30 games" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(screen.queryByText(/selected/)).not.toBeInTheDocument();

    fireEvent.click(headerCheckbox());
    fireEvent.click(screen.getByRole("button", { name: "Select all 30 games" }));
    fireEvent.click(headerCheckbox());
    expect(screen.queryByText(/selected/)).not.toBeInTheDocument();
  });

  it("doesn't offer it when every syncable entry already fits on one page", async () => {
    ownedEntries = makeEntries(5);
    renderPage();

    fireEvent.click(headerCheckbox());

    expect(screen.getByText("5 selected")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Select all/ })).not.toBeInTheDocument();
  });
});

// 26 up-to-date entries sort first ("Aaa …"), filling all of page 1, then 5 syncable ones.
function makeMostlySyncedEntries(): SteamEntry[] {
  const synced = Array.from({ length: 26 }, (_, i) =>
    entry(2000 + i, `Aaa Synced ${String(i + 1).padStart(2, "0")}`, "up_to_date")
  );
  const syncable = Array.from({ length: 5 }, (_, i) => entry(3000 + i, `Game ${i + 1}`, "new"));
  return [...synced, ...syncable];
}

const hideSyncedSwitch = () => screen.getByLabelText("Hide synced");

describe("SteamSyncPage on pages with nothing to sync, and Hide synced", { timeout: 20_000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    ownedEntries = makeMostlySyncedEntries();
    wishlistEntries = [];
  });

  it("offers Select all from a page that has nothing syncable on it", () => {
    renderPage();

    // Hide synced is on by default — turn it off to see the full page
    fireEvent.click(hideSyncedSwitch());

    expect(headerCheckbox()).toBeDisabled();
    expect(screen.getByText("Nothing to sync on this page.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Select all 5 games" }));

    expect(screen.getByText("5 selected")).toBeInTheDocument();
    expect(screen.getByText("All 5 games are selected.")).toBeInTheDocument();
  });

  it("hides up-to-date, already-wishlisted and ignored rows but keeps No catalog match", () => {
    ownedEntries = [
      ...makeMostlySyncedEntries(),
      entry(4000, "Ignored Game", "ignored"),
      entry(4001, "Unmatched Tool", "no_match"),
    ];
    renderPage();

    // Hide synced is on by default
    expect(hideSyncedSwitch()).toBeChecked();
    expect(screen.queryByText("Aaa Synced 01")).not.toBeInTheDocument();
    expect(screen.queryByText("Ignored Game")).not.toBeInTheDocument();
    expect(screen.getByText("Game 1")).toBeInTheDocument();
    expect(screen.getByText("Unmatched Tool")).toBeInTheDocument();
    expect(screen.getByText("1–6 of 6")).toBeInTheDocument();
    expect(headerCheckbox()).toBeEnabled();
  });

  it("keeps a synced parent visible while one of its DLC still needs syncing", () => {
    ownedEntries = [
      entry(5000, "Base Game", "up_to_date"),
      { ...entry(5001, "Base Game DLC", "new"), parentGameId: 5000 },
      entry(5002, "Other Synced Game", "up_to_date"),
    ];
    renderPage();

    // Hide synced is on by default
    expect(screen.getByText("Base Game")).toBeInTheDocument();
    expect(screen.queryByText("Other Synced Game")).not.toBeInTheDocument();
  });

  it("shows an all-synced message, and remembers the switch for the session", () => {
    ownedEntries = [entry(6000, "Done Game", "up_to_date")];
    const { unmount } = renderPage();

    // Hide synced is on by default, so the message shows immediately
    expect(hideSyncedSwitch()).toBeChecked();
    expect(
      screen.getByText("Everything is synced. Turn off Hide synced to see every entry.")
    ).toBeInTheDocument();
    unmount();

    renderPage();
    expect(hideSyncedSwitch()).toBeChecked();
  });
});

describe("SteamSyncPage Ignore selected and Un-ignore", { timeout: 20_000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    ownedEntries = [];
    wishlistEntries = [];
  });

  it("ignores the selected owned and wishlist entries after confirming", async () => {
    ownedEntries = [entry(100, "Owned New", "new"), entry(101, "Owned Done", "up_to_date")];
    wishlistEntries = [wishlistEntry(200, "Wished New", "new")];
    ignoreOwnedBulk.mockResolvedValue({ ignored: 1, failed: 0, failures: [] });
    ignoreWishlistBulk.mockResolvedValue({ ignored: 1, failed: 0, failures: [] });
    renderPage();

    fireEvent.click(headerCheckbox());
    fireEvent.click(screen.getByRole("button", { name: "Ignore selected" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Ignore 2 entries?")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Ignore" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Ignored 2 entries.", expect.anything()));
    expect(ignoreOwnedBulk).toHaveBeenCalledWith([100]);
    expect(ignoreWishlistBulk).toHaveBeenCalledWith([200]);
  });

  it("shows Un-ignore instead of Ignore on ignored rows and calls the right endpoint per source", async () => {
    ownedEntries = [entry(100, "Owned Ignored", "ignored")];
    wishlistEntries = [wishlistEntry(200, "Wished Ignored", "ignored"), wishlistEntry(201, "Wished New", "new")];
    unignoreOwned.mockResolvedValue(entry(100, "Owned Ignored", "new"));
    unignoreWishlist.mockResolvedValue(wishlistEntry(200, "Wished Ignored", "new"));
    renderPage();

    // Hide synced is on by default — turn it off to see the ignored rows
    fireEvent.click(hideSyncedSwitch());

    expect(screen.getAllByRole("button", { name: "Unignore" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Ignore" })).toHaveLength(1);

    const ownedRow = screen.getByText("Owned Ignored").closest("tr") as HTMLElement;
    fireEvent.click(within(ownedRow).getByRole("button", { name: "Unignore" }));
    const wishlistRow = screen.getByText("Wished Ignored").closest("tr") as HTMLElement;
    fireEvent.click(within(wishlistRow).getByRole("button", { name: "Unignore" }));

    await waitFor(() => expect(unignoreOwned).toHaveBeenCalledWith(100));
    expect(unignoreWishlist).toHaveBeenCalledWith(200);
  });

  it("shows a toast when un-ignoring an entry that still has no catalog match", async () => {
    ownedEntries = [entry(100, "Owned Ignored", "ignored")];
    unignoreOwned.mockResolvedValue(entry(100, "Owned Ignored", "no_match"));
    renderPage();

    // Hide synced is on by default — turn it off to see the ignored row
    fireEvent.click(hideSyncedSwitch());

    fireEvent.click(screen.getByRole("button", { name: "Unignore" }));

    await waitFor(() =>
      expect(toast.info).toHaveBeenCalledWith(
        "Un-ignored. Run Import to try matching it to IGDB again.",
        expect.anything()
      )
    );
  });
});

describe("SteamSyncPage Ignored only", { timeout: 20_000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    ownedEntries = [];
    wishlistEntries = [];
  });

  const ignoredOnlyCheckbox = () => screen.getByLabelText("Ignored only");

  it("shows only ignored rows across owned and wishlist, and takes precedence over Hide synced", () => {
    ownedEntries = [
      entry(100, "Ignored Owned", "ignored"),
      entry(101, "New Owned", "new"),
      entry(102, "Done Owned", "up_to_date"),
    ];
    wishlistEntries = [
      wishlistEntry(200, "Ignored Wished", "ignored"),
      wishlistEntry(201, "New Wished", "new"),
    ];
    renderPage();

    // Hide synced is on by default, so the ignored rows start hidden
    expect(screen.queryByText("Ignored Owned")).not.toBeInTheDocument();
    expect(screen.queryByText("Ignored Wished")).not.toBeInTheDocument();

    fireEvent.click(ignoredOnlyCheckbox());

    expect(screen.getByText("Ignored Owned")).toBeInTheDocument();
    expect(screen.getByText("Ignored Wished")).toBeInTheDocument();
    expect(screen.queryByText("New Owned")).not.toBeInTheDocument();
    expect(screen.queryByText("Done Owned")).not.toBeInTheDocument();
    expect(screen.queryByText("New Wished")).not.toBeInTheDocument();
    expect(screen.getByText("1–2 of 2")).toBeInTheDocument();

    // Turning Hide synced off must not bring the other rows back while
    // Ignored only is on
    fireEvent.click(hideSyncedSwitch());
    expect(screen.getByText("Ignored Owned")).toBeInTheDocument();
    expect(screen.queryByText("New Owned")).not.toBeInTheDocument();

    // Unchecking returns to the previous filter (Hide synced off: everything)
    fireEvent.click(ignoredOnlyCheckbox());
    expect(screen.getByText("New Owned")).toBeInTheDocument();
    expect(screen.getByText("Done Owned")).toBeInTheDocument();
    expect(screen.getByText("New Wished")).toBeInTheDocument();
  });

  it("says so when nothing is ignored, and remembers the checkbox for the session", () => {
    ownedEntries = [entry(100, "Owned New", "new")];
    const { unmount } = renderPage();

    fireEvent.click(ignoredOnlyCheckbox());
    expect(screen.getByText("No ignored entries.")).toBeInTheDocument();
    unmount();

    renderPage();
    expect(ignoredOnlyCheckbox()).toBeChecked();
    expect(screen.getByText("No ignored entries.")).toBeInTheDocument();
  });
});

describe("SteamSyncPage import progress", { timeout: 20_000 }, () => {
  const runningJob = (progress: { current: number; total: number } | null) => ({
    id: "steam_import",
    run: {
      status: "running" as const,
      startedAt: null,
      finishedAt: null,
      result: null,
      error: null,
      progress,
    },
    schedule: { enabled: false, cronExpression: null, nextRunAt: null, timezone: null },
  });

  const finishedJob = {
    id: "steam_import",
    run: {
      status: "completed" as const,
      startedAt: null,
      finishedAt: "2026-11-13T10:00:00Z",
      result: {},
      error: null,
      progress: null,
    },
    schedule: { enabled: false, cronExpression: null, nextRunAt: null, timezone: null },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    ownedEntries = [];
    wishlistEntries = [];
  });

  it("shows the progress bar and counts under the import button while importing", () => {
    jobsList = [runningJob({ current: 42, total: 100 })];
    renderPage();

    expect(screen.getByRole("button", { name: "Importing…" })).toBeDisabled();
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
    expect(screen.getByText("42 of 100")).toBeInTheDocument();
  });

  it("shows an indeterminate bar when the job reports no progress yet", () => {
    jobsList = [runningJob(null)];
    renderPage();

    expect(screen.getByRole("progressbar")).toBeInTheDocument();
    expect(screen.queryByText("42 of 100")).not.toBeInTheDocument();
  });

  it("refetches the entries when the import finishes, so the new rows appear", async () => {
    jobsList = [runningJob({ current: 42, total: 100 })];
    const { rerenderPage, queryClient } = renderPage();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    expect(screen.getByRole("button", { name: "Importing…" })).toBeDisabled();

    jobsList = [finishedJob];
    rerenderPage();

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["steam-entries"] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["steam-wishlist-entries"] });
    });
  });
});

describe("SteamSyncPage hideHeading", () => {
  it("hides the page heading when embedded in the tabbed sync page", () => {
    renderPage({ hideHeading: true });

    expect(screen.queryByRole("heading", { name: "Steam Sync" })).not.toBeInTheDocument();
  });

  it("shows the page heading when rendered on its own", () => {
    renderPage();

    expect(screen.getByRole("heading", { name: "Steam Sync" })).toBeInTheDocument();
  });
});
