import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "@mui/material/styles";
import { MemoryRouter } from "react-router-dom";
import { toast } from "react-toastify";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GogEntry, GogWishlistEntry } from "../../api/integrations";
import { createM3Theme } from "../../theme/createM3Theme";
import GogSyncPage from "../GogSyncPage";

vi.mock("react-toastify", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), dismiss: vi.fn() },
}));

let gogEntries: GogEntry[] = [];
let gogWishlistEntries: GogWishlistEntry[] = [];
let jobsList: import("../../api/types").JobSummary[] = [];
const syncGog = vi.fn();
const syncGogWishlist = vi.fn();
const ignoreGogBulk = vi.fn();
const ignoreGogWishlistBulk = vi.fn();
const unignoreGog = vi.fn();
const unignoreGogWishlist = vi.fn();
const idleMutation = () => ({ mutateAsync: vi.fn(), isPending: false });
vi.mock("../../hooks/useIntegrations", () => ({
  useGogEntries: () => ({ data: gogEntries }),
  useGogWishlistEntries: () => ({ data: gogWishlistEntries }),
  useSyncGogEntries: () => ({ mutateAsync: syncGog, isPending: false }),
  useSyncGogWishlistEntries: () => ({ mutateAsync: syncGogWishlist, isPending: false }),
  useIgnoreGogEntry: () => idleMutation(),
  useIgnoreGogWishlistEntry: () => idleMutation(),
  useIgnoreGogEntries: () => ({ mutateAsync: ignoreGogBulk, isPending: false }),
  useIgnoreGogWishlistEntries: () => ({ mutateAsync: ignoreGogWishlistBulk, isPending: false }),
  useUnignoreGogEntry: () => ({ mutateAsync: unignoreGog, isPending: false }),
  useUnignoreGogWishlistEntry: () => ({ mutateAsync: unignoreGogWishlist, isPending: false }),
  useUnlinkGogEntry: () => idleMutation(),
  useUnlinkGogWishlistEntry: () => idleMutation(),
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
vi.mock("../RelinkGogEntryDialog", () => ({
  default: ({ target }: { target: import("../RelinkGogEntryDialog").RelinkGogTarget | null }) =>
    target ? <div role="dialog">Relink {target.entry.gogName}</div> : null,
}));

function entry(productId: number, name: string, status: GogEntry["status"]): GogEntry {
  return {
    gogProductId: productId,
    gogName: name,
    status,
    gameId: status === "no_match" ? null : productId,
    gameName: status === "no_match" ? null : name,
    gameSlug: null,
    gameCoverUrl: null,
    parentGameId: null,
  };
}

function wishlistEntry(
  productId: number,
  name: string,
  status: GogWishlistEntry["status"]
): GogWishlistEntry {
  return {
    gogProductId: productId,
    gogName: name,
    status,
    gameId: status === "no_match" ? null : productId,
    gameName: status === "no_match" ? null : name,
    gameSlug: null,
    gameCoverUrl: null,
    parentGameId: null,
  };
}

// 30 syncable entries (more than one 25-row page) plus 2 No catalog match entries.
function makeEntries(syncable: number): GogEntry[] {
  const list = Array.from({ length: syncable }, (_, i) =>
    entry(1000 + i, `Game ${String(i + 1).padStart(2, "0")}`, "new")
  );
  return [...list, entry(1, "Zzz Unmatched A", "no_match"), entry(2, "Zzz Unmatched B", "no_match")];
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
          <GogSyncPage {...props} />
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
describe("GogSyncPage select all", { timeout: 20_000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    syncGog.mockResolvedValue({ synced: 30, failed: 0, failures: [] });
    syncGogWishlist.mockResolvedValue({ synced: 0, failed: 0, failures: [] });
    gogEntries = makeEntries(30);
    gogWishlistEntries = [];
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
    const ids = syncGog.mock.calls[0][0] as number[];
    expect(ids).toHaveLength(30);
    expect(ids).not.toContain(1);
    expect(ids).not.toContain(2);
  });

  it("doesn't offer it when every syncable entry already fits on one page", async () => {
    gogEntries = makeEntries(5);
    renderPage();

    fireEvent.click(headerCheckbox());

    expect(screen.getByText("5 selected")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Select all/ })).not.toBeInTheDocument();
  });
});

// 26 up-to-date entries sort first ("Aaa …"), filling all of page 1, then 5 syncable ones.
function makeMostlySyncedEntries(): GogEntry[] {
  const synced = Array.from({ length: 26 }, (_, i) =>
    entry(2000 + i, `Aaa Synced ${String(i + 1).padStart(2, "0")}`, "up_to_date")
  );
  const syncable = Array.from({ length: 5 }, (_, i) => entry(3000 + i, `Game ${i + 1}`, "new"));
  return [...synced, ...syncable];
}

const hideSyncedSwitch = () => screen.getByLabelText("Hide synced");

describe("GogSyncPage Hide synced", { timeout: 20_000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    gogEntries = makeMostlySyncedEntries();
    gogWishlistEntries = [];
  });

  it("hides up-to-date and ignored rows but keeps No catalog match", () => {
    gogEntries = [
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
    gogEntries = [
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
    gogEntries = [entry(6000, "Done Game", "up_to_date")];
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

describe("GogSyncPage Ignore selected and Un-ignore", { timeout: 20_000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    gogEntries = [];
    gogWishlistEntries = [];
  });

  it("ignores the selected entries after confirming", async () => {
    gogEntries = [entry(100, "Owned New", "new"), entry(101, "Owned Done", "up_to_date")];
    ignoreGogBulk.mockResolvedValue({ ignored: 1, failed: 0, failures: [] });
    renderPage();

    fireEvent.click(headerCheckbox());
    fireEvent.click(screen.getByRole("button", { name: "Ignore selected" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Ignore 1 entry?")).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Ignore" }));

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Ignored 1 entry.", expect.anything()));
    expect(ignoreGogBulk).toHaveBeenCalledWith([100]);
  });

  it("shows Un-ignore instead of Ignore on ignored rows", async () => {
    gogEntries = [entry(100, "Owned Ignored", "ignored"), entry(101, "Owned New", "new")];
    unignoreGog.mockResolvedValue(entry(100, "Owned Ignored", "new"));
    renderPage();

    // Hide synced is on by default — turn it off to see the ignored row
    fireEvent.click(hideSyncedSwitch());

    expect(screen.getAllByRole("button", { name: "Unignore" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Ignore" })).toHaveLength(1);

    const ignoredRow = screen.getByText("Owned Ignored").closest("tr") as HTMLElement;
    fireEvent.click(within(ignoredRow).getByRole("button", { name: "Unignore" }));

    await waitFor(() => expect(unignoreGog).toHaveBeenCalledWith(100));
  });

  it("shows a toast when un-ignoring an entry that still has no catalog match", async () => {
    gogEntries = [entry(100, "Owned Ignored", "ignored")];
    unignoreGog.mockResolvedValue(entry(100, "Owned Ignored", "no_match"));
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

describe("GogSyncPage import progress", { timeout: 20_000 }, () => {
  const runningJob = (progress: { current: number; total: number } | null) => ({
    id: "gog_import",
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
    id: "gog_import",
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
    gogEntries = [];
    gogWishlistEntries = [];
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
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["gog-entries"] });
    });
  });
});

describe("GogSyncPage row actions", { timeout: 20_000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    syncGog.mockResolvedValue({ synced: 1, failed: 0, failures: [] });
    syncGogWishlist.mockResolvedValue({ synced: 1, failed: 0, failures: [] });
    gogEntries = [];
    gogWishlistEntries = [];
  });

  it("syncs one row from its own Sync button", async () => {
    gogEntries = [entry(100, "Owned New", "new")];
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Sync" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText('Sync "Owned New"?')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Sync" }));

    await waitFor(() => expect(syncGog).toHaveBeenCalledWith([100]));
  });

  it("offers Add as custom game on No catalog match rows, opening the relink dialog", () => {
    gogEntries = [entry(1, "Zzz Unmatched A", "no_match"), entry(100, "Owned New", "new")];
    renderPage();

    expect(screen.getByRole("button", { name: "Add as custom game" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Add as custom game" }));

    expect(screen.getByRole("dialog")).toHaveTextContent("Relink Zzz Unmatched A");
  });

  it("shows no Add as custom game button on matched rows", () => {
    gogEntries = [entry(100, "Owned New", "new")];
    renderPage();

    expect(screen.queryByRole("button", { name: "Add as custom game" })).not.toBeInTheDocument();
  });
});

describe("GogSyncPage Ignored only", { timeout: 20_000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    gogEntries = [];
    gogWishlistEntries = [];
  });

  const ignoredOnlyCheckbox = () => screen.getByLabelText("Ignored only");

  it("shows only ignored rows when checked, and takes precedence over Hide synced", () => {
    gogEntries = [
      entry(100, "Ignored Game", "ignored"),
      entry(101, "New Game", "new"),
      entry(102, "Done Game", "up_to_date"),
    ];
    renderPage();

    // Hide synced is on by default, so the ignored row starts hidden
    expect(screen.queryByText("Ignored Game")).not.toBeInTheDocument();

    fireEvent.click(ignoredOnlyCheckbox());

    expect(screen.getByText("Ignored Game")).toBeInTheDocument();
    expect(screen.queryByText("New Game")).not.toBeInTheDocument();
    expect(screen.queryByText("Done Game")).not.toBeInTheDocument();
    expect(screen.getByText("1–1 of 1")).toBeInTheDocument();

    // Turning Hide synced off must not bring the other rows back while
    // Ignored only is on
    fireEvent.click(hideSyncedSwitch());
    expect(screen.getByText("Ignored Game")).toBeInTheDocument();
    expect(screen.queryByText("New Game")).not.toBeInTheDocument();
    expect(screen.queryByText("Done Game")).not.toBeInTheDocument();

    // Unchecking returns to the previous filter (Hide synced off: everything)
    fireEvent.click(ignoredOnlyCheckbox());
    expect(screen.getByText("Ignored Game")).toBeInTheDocument();
    expect(screen.getByText("New Game")).toBeInTheDocument();
    expect(screen.getByText("Done Game")).toBeInTheDocument();
  });

  it("keeps an ignored DLC reachable under its synced parent", () => {
    gogEntries = [
      entry(5000, "Base Game", "up_to_date"),
      { ...entry(5001, "Base Game DLC", "ignored"), parentGameId: 5000 },
      entry(5002, "Other Ignored Game", "ignored"),
    ];
    renderPage();

    fireEvent.click(ignoredOnlyCheckbox());

    expect(screen.getByText("Base Game")).toBeInTheDocument();
    expect(screen.getByText("Other Ignored Game")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show DLC" }));
    expect(screen.getByText("Base Game DLC")).toBeInTheDocument();
  });

  it("says so when nothing is ignored, and remembers the checkbox for the session", () => {
    gogEntries = [entry(100, "Owned New", "new")];
    const { unmount } = renderPage();

    fireEvent.click(ignoredOnlyCheckbox());
    expect(screen.getByText("No ignored entries.")).toBeInTheDocument();
    unmount();

    renderPage();
    expect(ignoredOnlyCheckbox()).toBeChecked();
    expect(screen.getByText("No ignored entries.")).toBeInTheDocument();
  });
});

describe("GogSyncPage hideHeading", () => {
  it("hides the page heading when embedded in the tabbed sync page", () => {
    renderPage({ hideHeading: true });

    expect(screen.queryByRole("heading", { name: "GOG Sync" })).not.toBeInTheDocument();
  });

  it("shows the page heading when rendered on its own", () => {
    renderPage();

    expect(screen.getByRole("heading", { name: "GOG Sync" })).toBeInTheDocument();
  });
});

describe("GogSyncPage wishlist", { timeout: 20_000 }, () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.sessionStorage.clear();
    gogEntries = [];
    gogWishlistEntries = [];
    syncGog.mockResolvedValue({ synced: 1, failed: 0, failures: [] });
    syncGogWishlist.mockResolvedValue({ synced: 1, failed: 0, failures: [] });
  });

  it("shows owned and wishlist rows in one table, labelled by GOG Status", () => {
    gogEntries = [entry(100, "Owned New", "new")];
    gogWishlistEntries = [wishlistEntry(200, "Wishlisted New", "new")];
    renderPage();

    expect(screen.getByText("Owned New")).toBeInTheDocument();
    expect(screen.getByText("Wishlisted New")).toBeInTheDocument();
    expect(screen.getByText("GOG Status")).toBeInTheDocument();
    expect(screen.getAllByText("Owned")).toHaveLength(1);
    expect(screen.getAllByText("Wishlisted")).toHaveLength(1);
    expect(screen.getByText("GOG Library & Wishlist")).toBeInTheDocument();
  });

  it("hides already-wishlisted rows while Hide synced is on", () => {
    gogEntries = [entry(100, "Owned New", "new")];
    gogWishlistEntries = [wishlistEntry(200, "Wishlisted Done", "already_wishlisted")];
    renderPage();

    expect(screen.getByText("Owned New")).toBeInTheDocument();
    expect(screen.queryByText("Wishlisted Done")).not.toBeInTheDocument();

    fireEvent.click(hideSyncedSwitch());
    expect(screen.getByText("Wishlisted Done")).toBeInTheDocument();
    expect(screen.getByText("Already wishlisted")).toBeInTheDocument();
  });

  it("syncs a wishlist row through the wishlist mutation, not the owned one", async () => {
    gogWishlistEntries = [wishlistEntry(200, "Wishlisted New", "new")];
    renderPage();

    fireEvent.click(screen.getByRole("button", { name: "Sync" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText('Sync "Wishlisted New"?')).toBeInTheDocument();
    expect(
      within(dialog).getByText('This will add "Wishlisted New" to your Wishlist (GOG Galaxy, Digital, GOG).')
    ).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Sync" }));

    await waitFor(() => expect(syncGogWishlist).toHaveBeenCalledWith([200]));
    expect(syncGog).not.toHaveBeenCalled();
  });

  it("splits a mixed bulk sync across the owned and wishlist mutations", async () => {
    gogEntries = [entry(100, "Owned New", "new")];
    gogWishlistEntries = [wishlistEntry(200, "Wishlisted New", "new")];
    renderPage();

    fireEvent.click(headerCheckbox());
    fireEvent.click(screen.getByRole("button", { name: "Sync selected" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Sync 2 entries?")).toBeInTheDocument();
    // One line per game, each saying which list it comes from.
    expect(within(dialog).getByText(/1 new game to your library/)).toBeInTheDocument();
    expect(within(dialog).getByText(/1 game to your wishlist/)).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole("button", { name: "Sync" }));

    await waitFor(() => expect(syncGog).toHaveBeenCalledWith([100]));
    await waitFor(() => expect(syncGogWishlist).toHaveBeenCalledWith([200]));
  });

  it("nests a wishlisted DLC under its owned parent, across sources", () => {
    gogEntries = [entry(5000, "Base Game", "up_to_date")];
    gogWishlistEntries = [
      { ...wishlistEntry(5001, "Base Game DLC", "new"), parentGameId: 5000 },
    ];
    renderPage();

    // Hide synced is on by default — the parent stays visible because its DLC
    // still needs syncing, even though the DLC is on the wishlist.
    expect(screen.getByText("Base Game")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Show DLC" }));
    expect(screen.getByText("Base Game DLC")).toBeInTheDocument();
    const dlcRow = screen.getByText("Base Game DLC").closest("tr") as HTMLElement;
    expect(within(dlcRow).getByText("Wishlisted")).toBeInTheDocument();
  });

  it("ignores a wishlist row through the wishlist mutation", async () => {
    gogWishlistEntries = [wishlistEntry(200, "Wishlisted New", "new")];
    ignoreGogWishlistBulk.mockResolvedValue({ ignored: 1, failed: 0, failures: [] });
    renderPage();

    fireEvent.click(headerCheckbox());
    fireEvent.click(screen.getByRole("button", { name: "Ignore selected" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Ignore" }));

    await waitFor(() => expect(ignoreGogWishlistBulk).toHaveBeenCalledWith([200]));
    expect(ignoreGogBulk).not.toHaveBeenCalled();
  });

  it("refetches the wishlist entries when the import finishes", async () => {
    const runningJob = {
      id: "gog_import",
      run: {
        status: "running" as const,
        startedAt: null,
        finishedAt: null,
        result: null,
        error: null,
        progress: null,
      },
      schedule: { enabled: false, cronExpression: null, nextRunAt: null, timezone: null },
    };
    const finishedJob = {
      ...runningJob,
      run: { ...runningJob.run, status: "completed" as const, finishedAt: "2026-11-13T10:00:00Z" },
    };
    jobsList = [runningJob];
    const { rerenderPage, queryClient } = renderPage();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");

    jobsList = [finishedJob];
    rerenderPage();

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["gog-wishlist-entries"] });
    });
  });
});
