import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ThemeProvider } from "@mui/material/styles";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { JobSummary, PlatformResponse } from "../../api/types";
import { createM3Theme } from "../../theme/createM3Theme";
import IntegrationsPage from "../IntegrationsPage";

vi.mock("react-toastify", () => ({
  toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() },
}));

const platforms = [
  { id: 1, name: "Steam" },
  { id: 2, name: "PC (Microsoft Windows)" },
  { id: 3, name: "GOG Galaxy" },
] as unknown as PlatformResponse[];

vi.mock("../../hooks/usePlatforms", () => ({
  usePlatforms: () => ({ data: platforms }),
}));

const saveSteamId = vi.fn();
const saveSyncPlatform = vi.fn();
const idleMutation = () => ({ mutateAsync: vi.fn(), isPending: false });

vi.mock("../../hooks/useIntegrations", () => ({
  useIntegrationsStatus: () => ({
    data: {
      igdbConfigured: true,
      steamApiKeyConfigured: true,
      steamId64: "76561197960287930",
      steamSyncPlatformId: 2,
      gogConfigured: false,
      gogUsername: null,
      gogSyncPlatformId: null,
      epicConnected: false,
      epicDisplayName: null,
      epicSyncPlatformId: null,
      itadConfigured: false,
      itadCountry: "CA",
      platpricesConfigured: false,
      platpricesRegion: "CA",
      nintendoCountry: "CA",
      retroachievementsConfigured: false,
      retroachievementsUsername: null,
    },
  }),
  useUpdateSteamId: () => ({ mutateAsync: saveSteamId, isPending: false }),
  useUpdateSyncPlatform: () => ({ mutateAsync: saveSyncPlatform, isPending: false }),
  useUpdateEpicMobileSyncPlatform: () => idleMutation(),
  useConnectGog: () => idleMutation(),
  useDisconnectGog: () => idleMutation(),
  useGogStatus: () => ({
    data: { configured: false, username: null, authorizeUrl: "https://example.com/gog" },
  }),
  useConnectEpic: () => idleMutation(),
  useDisconnectEpic: () => idleMutation(),
  useEpicStatus: () => ({
    data: { connected: false, displayName: null, loginUrl: "https://example.com/epic" },
  }),
}));

vi.mock("../../hooks/useAchievements", () => ({
  useRetroAchievementsStatus: () => ({
    data: { configured: false, username: null, apiKeyConfigured: false },
  }),
  useUpdateRetroAchievementsSettings: () => idleMutation(),
}));

vi.mock("../../hooks/usePlaynite", () => ({
  usePlayniteConfig: () => ({ data: null }),
  useUpdatePlayniteConfig: () => idleMutation(),
  useTestPlayniteConnection: () => idleMutation(),
  useClearPlayniteCache: () => idleMutation(),
}));

// The Steam/GOG/Epic sections render their import job's JobCard and the
// ITAD/PlatPrices/Nintendo sections their price-refresh job's JobCard, which
// read their jobs through the single-job status endpoint (the jobs list never
// contains these jobs — they are listed=False) and run jobs through these
// hooks (same mocks as JobsSection).
let jobsList: JobSummary[] = [];
vi.mock("../../hooks/useJobs", () => ({
  useJobsList: () => ({ data: [] }),
  useJobStatus: (jobId: string) => ({ data: jobsList.find((job) => job.id === jobId) }),
  useRunJob: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useAcknowledgeJobStatus: () => ({ mutateAsync: vi.fn() }),
  useUpdateJobSchedule: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useJobLogs: () => ({ data: [], isLoading: false, isError: false }),
  useJobLog: () => ({ data: undefined, isLoading: false, isError: false }),
  useClearJobLogs: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

function idleJob(id: string): JobSummary {
  return {
    id,
    run: {
      status: "idle",
      startedAt: null,
      finishedAt: null,
      result: null,
      error: null,
      progress: null,
    },
    schedule: { enabled: false, cronExpression: null, nextRunAt: null, timezone: null },
  };
}

function renderPage() {
  return render(
    <ThemeProvider theme={createM3Theme("light", "normal")}>
      <MemoryRouter>
        <IntegrationsPage />
      </MemoryRouter>
    </ThemeProvider>
  );
}

describe("IntegrationsPage Steam sync platform picker", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("shows the stored platform and saves the new id on change", async () => {
    const user = userEvent.setup();
    render(
      <ThemeProvider theme={createM3Theme("light", "normal")}>
        <MemoryRouter>
          <IntegrationsPage />
        </MemoryRouter>
      </ThemeProvider>
    );

    // Sections start folded; the Steam section is the second expand button.
    await user.click(screen.getAllByRole("button", { name: "Expand" })[1]);

    const picker = screen.getByRole("combobox", { name: "Platform for imported games" });
    expect(picker).toHaveTextContent("PC (Microsoft Windows)");
    expect(
      screen.getByText("New games imported or synced from Steam land on this platform.")
    ).toBeInTheDocument();

    await user.click(picker);
    await user.click(await screen.findByRole("option", { name: "Steam" }));

    expect(saveSyncPlatform).toHaveBeenCalledWith(1);
    expect(saveSteamId).not.toHaveBeenCalled();
  }, 20000);
});

describe("IntegrationsPage import job cards", () => {
  beforeEach(() => {
    jobsList = [
      idleJob("steam_import"),
      idleJob("gog_import"),
      idleJob("epic_import"),
      idleJob("itad_refresh"),
      idleJob("platprices_refresh"),
      idleJob("nintendo_refresh"),
    ];
  });

  it("renders the Steam import job card in the Steam section with its status and Run button", async () => {
    const user = userEvent.setup();
    renderPage();

    // Sections start folded; the Steam section is the second expand button.
    // Collapse keeps its children mounted while closed, so the card is in the
    // document before expanding — just not visible.
    expect(screen.getByText("Steam import")).toBeInTheDocument();
    expect(screen.getByText("Steam import")).not.toBeVisible();

    await user.click(screen.getAllByRole("button", { name: "Expand" })[1]);

    await waitFor(() => expect(screen.getByText("Steam import")).toBeVisible());
    expect(
      screen.getByText(/Fetches your Steam library and matches it to your catalog/),
    ).toBeVisible();
    // All six job cards stay mounted (Collapse never unmounts), so there
    // is one Run button per card in section order — only Steam's is visible.
    // (ByText, unlike ByRole, also finds elements inside a hidden Collapse.)
    const runButtons = screen.getAllByText("Run now");
    expect(runButtons).toHaveLength(6);
    expect(runButtons[0]).toBeVisible();
    expect(runButtons[1]).not.toBeVisible();
    expect(runButtons[2]).not.toBeVisible();
    expect(runButtons[3]).not.toBeVisible();
    expect(runButtons[4]).not.toBeVisible();
    expect(runButtons[5]).not.toBeVisible();
    expect(screen.getAllByText("Idle")).toHaveLength(6);
  }, 20000);

  it("renders the GOG import job card in the GOG section with its status and Run button", async () => {
    const user = userEvent.setup();
    renderPage();

    // Sections start folded; the GOG section is the third expand button.
    await user.click(screen.getAllByRole("button", { name: "Expand" })[2]);

    await waitFor(() => expect(screen.getByText("GOG Import")).toBeVisible());
    expect(
      screen.getByText(/Fetches your GOG library and matches it to your catalog/),
    ).toBeVisible();
    // All six job cards stay mounted (Collapse never unmounts), so there
    // is one Run button per card in section order — only GOG's is visible.
    // (ByText, unlike ByRole, also finds elements inside a hidden Collapse.)
    const runButtons = screen.getAllByText("Run now");
    expect(runButtons).toHaveLength(6);
    expect(runButtons[0]).not.toBeVisible();
    expect(runButtons[1]).toBeVisible();
    expect(runButtons[2]).not.toBeVisible();
    expect(runButtons[3]).not.toBeVisible();
    expect(runButtons[4]).not.toBeVisible();
    expect(runButtons[5]).not.toBeVisible();
    expect(screen.getAllByText("Idle")).toHaveLength(6);
  }, 20000);

  it("renders no import job card when the job is absent from the list", () => {
    jobsList = [];
    renderPage();

    expect(screen.queryByText("Steam import")).not.toBeInTheDocument();
    expect(screen.queryByText("GOG Import")).not.toBeInTheDocument();
    expect(screen.queryByText("Epic Games Store import")).not.toBeInTheDocument();
    expect(screen.queryByText("ITAD price refresh")).not.toBeInTheDocument();
    expect(screen.queryByText("PlatPrices price refresh")).not.toBeInTheDocument();
    expect(screen.queryByText("Nintendo eShop price refresh")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Run now" })).not.toBeInTheDocument();
  });
});

describe("IntegrationsPage price refresh job cards", () => {
  beforeEach(() => {
    jobsList = [
      idleJob("steam_import"),
      idleJob("gog_import"),
      idleJob("epic_import"),
      idleJob("itad_refresh"),
      idleJob("platprices_refresh"),
      idleJob("nintendo_refresh"),
    ];
  });

  it("renders the ITAD price refresh job card in the ITAD section with its status and Run button", async () => {
    const user = userEvent.setup();
    renderPage();

    // Sections start folded; the ITAD section is the seventh expand button.
    // Collapse keeps its children mounted while closed, so the card is in the
    // document before expanding — just not visible.
    expect(screen.getByText("ITAD price refresh")).toBeInTheDocument();
    expect(screen.getByText("ITAD price refresh")).not.toBeVisible();

    await user.click(screen.getAllByRole("button", { name: "Expand" })[6]);

    await waitFor(() => expect(screen.getByText("ITAD price refresh")).toBeVisible());
    expect(
      screen.getByText(/Refreshes sale prices and historical lows for wishlisted/),
    ).toBeVisible();
    const runButtons = screen.getAllByText("Run now");
    expect(runButtons).toHaveLength(6);
    expect(runButtons[3]).toBeVisible();
    expect(runButtons[0]).not.toBeVisible();
    expect(runButtons[4]).not.toBeVisible();
    expect(runButtons[5]).not.toBeVisible();
    expect(screen.getAllByText("Idle")).toHaveLength(6);
  }, 20000);

  it("renders the PlatPrices price refresh job card in the PlatPrices section with its status and Run button", async () => {
    const user = userEvent.setup();
    renderPage();

    // Sections start folded; the PlatPrices section is the eighth expand button.
    await user.click(screen.getAllByRole("button", { name: "Expand" })[7]);

    await waitFor(() => expect(screen.getByText("PlatPrices price refresh")).toBeVisible());
    expect(
      screen.getByText(/Refreshes sale prices for wishlisted PlayStation games/),
    ).toBeVisible();
    const runButtons = screen.getAllByText("Run now");
    expect(runButtons).toHaveLength(6);
    expect(runButtons[4]).toBeVisible();
    expect(runButtons[3]).not.toBeVisible();
    expect(runButtons[5]).not.toBeVisible();
    expect(screen.getAllByText("Idle")).toHaveLength(6);
  }, 20000);

  it("renders the Nintendo price refresh job card in the Nintendo section with its status and Run button", async () => {
    const user = userEvent.setup();
    renderPage();

    // Sections start folded; the Nintendo section is the ninth expand button.
    await user.click(screen.getAllByRole("button", { name: "Expand" })[8]);

    await waitFor(() => expect(screen.getByText("Nintendo eShop price refresh")).toBeVisible());
    expect(
      screen.getByText(/Refreshes sale prices for wishlisted Switch games/),
    ).toBeVisible();
    const runButtons = screen.getAllByText("Run now");
    expect(runButtons).toHaveLength(6);
    expect(runButtons[5]).toBeVisible();
    expect(runButtons[3]).not.toBeVisible();
    expect(runButtons[4]).not.toBeVisible();
    expect(screen.getAllByText("Idle")).toHaveLength(6);
  }, 20000);
});
