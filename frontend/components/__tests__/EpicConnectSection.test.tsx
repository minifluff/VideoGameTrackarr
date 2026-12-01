import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ThemeProvider } from "@mui/material/styles";
import { AxiosError, AxiosHeaders } from "axios";
import { MemoryRouter } from "react-router-dom";
import { toast } from "react-toastify";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EpicStatus } from "../../api/integrations";
import type { JobSummary, PlatformResponse } from "../../api/types";
import { createM3Theme } from "../../theme/createM3Theme";
import EpicConnectSection from "../EpicConnectSection";

vi.mock("react-toastify", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), dismiss: vi.fn() },
}));

const platforms = [
  { id: 1, name: "Steam" },
  { id: 2, name: "PC (Microsoft Windows)" },
  { id: 3, name: "GOG Galaxy" },
] as unknown as PlatformResponse[];

vi.mock("../../hooks/usePlatforms", () => ({
  usePlatforms: () => ({ data: platforms }),
}));

const LOGIN_URL = "https://www.epicgames.com/id/login?redirectUrl=x";
const PAGE =
  '{"redirectUrl":"https://localhost/launcher/authorized?code=abc123","authorizationCode":"abc123","sid":null}';
const PASTE_LABEL = "What the Epic page showed";

let status: EpicStatus = { connected: false, displayName: null, loginUrl: LOGIN_URL };
let integrationsStatus = {
  igdbConfigured: false,
  steamApiKeyConfigured: false,
  steamId64: null,
  steamSyncPlatformId: null,
  gogConfigured: false,
  gogUsername: null,
  gogSyncPlatformId: null,
  epicConnected: false,
  epicDisplayName: null,
  epicSyncPlatformId: null as number | null,
  epicAndroidSyncPlatformId: null as number | null,
  epicIosSyncPlatformId: null as number | null,
};
const connect = vi.fn();
const disconnect = vi.fn();
const saveSyncPlatform = vi.fn();
const saveAndroidSyncPlatform = vi.fn();
const saveIosSyncPlatform = vi.fn();
vi.mock("../../hooks/useIntegrations", () => ({
  useEpicStatus: () => ({ data: status }),
  useConnectEpic: () => ({ mutateAsync: connect, isPending: false }),
  useDisconnectEpic: () => ({ mutateAsync: disconnect, isPending: false }),
  useIntegrationsStatus: () => ({ data: integrationsStatus }),
  useUpdateSyncPlatform: () => ({ mutateAsync: saveSyncPlatform, isPending: false }),
  useUpdateEpicMobileSyncPlatform: (kind: "android" | "ios") => ({
    mutateAsync: kind === "android" ? saveAndroidSyncPlatform : saveIosSyncPlatform,
    isPending: false,
  }),
}));

// The section renders its epic_import job's JobCard, which reads its job
// through the single-job status endpoint (the jobs list never contains it —
// epic_import is listed=False) and runs jobs through these hooks (same mocks
// as JobsSection).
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

function renderSection(open = true) {
  return render(
    <ThemeProvider theme={createM3Theme("light", "normal")}>
      <MemoryRouter>
        <EpicConnectSection open={open} onToggle={() => {}} />
      </MemoryRouter>
    </ThemeProvider>
  );
}

describe("EpicConnectSection", () => {
  const popup = { close: vi.fn() };

  beforeEach(() => {
    vi.clearAllMocks();
    jobsList = [idleJob("epic_import")];
    status = { connected: false, displayName: null, loginUrl: LOGIN_URL };
    integrationsStatus = {
      igdbConfigured: false,
      steamApiKeyConfigured: false,
      steamId64: null,
      steamSyncPlatformId: null,
      gogConfigured: false,
      gogUsername: null,
      gogSyncPlatformId: null,
      epicConnected: false,
      epicDisplayName: null,
      epicSyncPlatformId: null,
      epicAndroidSyncPlatformId: null,
      epicIosSyncPlatformId: null,
    };
    vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
  });

  it("opens Epic's sign-in in a popup and shows the steps", () => {
    renderSection();

    expect(screen.getByText("Not connected")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Sign in to Epic Games" }));

    expect(window.open).toHaveBeenCalledWith(
      LOGIN_URL,
      "vgt-epic-login",
      expect.stringContaining("popup")
    );
    expect(screen.getByLabelText(PASTE_LABEL)).toBeInTheDocument();
    expect(screen.getByText(/Select all of it and copy it/)).toBeInTheDocument();
  });

  it("connects as soon as the page's text is pasted, then closes the popup", async () => {
    connect.mockResolvedValue({ connected: true, displayName: "Jill", loginUrl: LOGIN_URL });
    renderSection();
    fireEvent.click(screen.getByRole("button", { name: "Sign in to Epic Games" }));

    fireEvent.change(screen.getByLabelText(PASTE_LABEL), { target: { value: PAGE } });

    await waitFor(() => expect(connect).toHaveBeenCalledWith(PAGE));
    await waitFor(() => expect(popup.close).toHaveBeenCalled());
    expect(toast.success).toHaveBeenCalledWith("Connected to Epic as Jill.", expect.anything());
  });

  it("waits for the Connect button when only the code is pasted", async () => {
    connect.mockResolvedValue({ connected: true, displayName: null, loginUrl: LOGIN_URL });
    renderSection();
    fireEvent.click(screen.getByRole("button", { name: "Sign in to Epic Games" }));

    fireEvent.change(screen.getByLabelText(PASTE_LABEL), { target: { value: "abc123" } });
    expect(connect).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Connect" }));

    await waitFor(() => expect(connect).toHaveBeenCalledWith("abc123"));
  });

  it("explains a rejected sign-in and keeps the popup open", async () => {
    connect.mockRejectedValue(
      new AxiosError("bad", "ERR_BAD_REQUEST", undefined, undefined, {
        status: 422,
        statusText: "Unprocessable",
        data: {},
        headers: {},
        config: { headers: new AxiosHeaders() },
      })
    );
    renderSection();
    fireEvent.click(screen.getByRole("button", { name: "Sign in to Epic Games" }));

    fireEvent.change(screen.getByLabelText(PASTE_LABEL), { target: { value: PAGE } });

    expect(await screen.findByText(/Epic didn't accept that sign-in/)).toBeInTheDocument();
    expect(popup.close).not.toHaveBeenCalled();
  });

  it("shows who is connected and disconnects after confirming", async () => {
    status = { connected: true, displayName: "Jill", loginUrl: LOGIN_URL };
    disconnect.mockResolvedValue({ connected: false, displayName: null, loginUrl: LOGIN_URL });
    renderSection();

    expect(screen.getByText("Connected as Jill")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Sign in to Epic Games" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Disconnect" }).at(-1)!);

    await waitFor(() => expect(disconnect).toHaveBeenCalled());
  });

  it("shows the stored sync platform and saves the new id on change", async () => {
    const user = userEvent.setup();
    status = { connected: true, displayName: "Jill", loginUrl: LOGIN_URL };
    integrationsStatus = { ...integrationsStatus, epicConnected: true, epicSyncPlatformId: 2 };
    renderSection();

    expect(
      screen.getByRole("combobox", { name: "Platform for imported games" })
    ).toHaveTextContent("PC (Microsoft Windows)");
    expect(
      screen.getByText("New games imported or synced from Epic land on this platform.")
    ).toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "Platform for imported games" }));
    await user.click(await screen.findByRole("option", { name: "Steam" }));

    expect(saveSyncPlatform).toHaveBeenCalledWith(1);
  });

  it("saves null when the Default option is picked", async () => {
    const user = userEvent.setup();
    status = { connected: true, displayName: "Jill", loginUrl: LOGIN_URL };
    integrationsStatus = { ...integrationsStatus, epicConnected: true, epicSyncPlatformId: 2 };
    renderSection();

    await user.click(screen.getByRole("combobox", { name: "Platform for imported games" }));
    await user.click(
      await screen.findByRole("option", { name: "Default (PC (Microsoft Windows))" })
    );

    expect(saveSyncPlatform).toHaveBeenCalledWith(null);
  });

  it("shows the stored Android and iOS sync platforms and saves each on change", async () => {
    const user = userEvent.setup();
    status = { connected: true, displayName: "Jill", loginUrl: LOGIN_URL };
    integrationsStatus = {
      ...integrationsStatus,
      epicConnected: true,
      epicAndroidSyncPlatformId: 1,
      epicIosSyncPlatformId: 3,
    };
    renderSection();

    expect(
      screen.getByRole("combobox", { name: "Platform for Android games" })
    ).toHaveTextContent("Steam");
    expect(screen.getByRole("combobox", { name: "Platform for iOS games" })).toHaveTextContent(
      "GOG Galaxy"
    );
    expect(
      screen.getByText("New games imported or synced from Epic (Android) land on this platform.")
    ).toBeInTheDocument();
    expect(
      screen.getByText("New games imported or synced from Epic (iOS) land on this platform.")
    ).toBeInTheDocument();

    await user.click(screen.getByRole("combobox", { name: "Platform for Android games" }));
    await user.click(await screen.findByRole("option", { name: "GOG Galaxy" }));
    expect(saveAndroidSyncPlatform).toHaveBeenCalledWith(3);
    expect(saveIosSyncPlatform).not.toHaveBeenCalled();

    await user.click(screen.getByRole("combobox", { name: "Platform for iOS games" }));
    await user.click(await screen.findByRole("option", { name: "Steam" }));
    expect(saveIosSyncPlatform).toHaveBeenCalledWith(1);
    expect(saveAndroidSyncPlatform).toHaveBeenCalledTimes(1);
  });

  it("saves null when the Android Default option is picked", async () => {
    const user = userEvent.setup();
    status = { connected: true, displayName: "Jill", loginUrl: LOGIN_URL };
    integrationsStatus = {
      ...integrationsStatus,
      epicConnected: true,
      epicAndroidSyncPlatformId: 1,
    };
    renderSection();

    await user.click(screen.getByRole("combobox", { name: "Platform for Android games" }));
    await user.click(await screen.findByRole("option", { name: "Default (Android)" }));

    expect(saveAndroidSyncPlatform).toHaveBeenCalledWith(null);
  });

  it("saves null when the iOS Default option is picked", async () => {
    const user = userEvent.setup();
    status = { connected: true, displayName: "Jill", loginUrl: LOGIN_URL };
    integrationsStatus = {
      ...integrationsStatus,
      epicConnected: true,
      epicIosSyncPlatformId: 3,
    };
    renderSection();

    await user.click(screen.getByRole("combobox", { name: "Platform for iOS games" }));
    await user.click(await screen.findByRole("option", { name: "Default (iOS)" }));

    expect(saveIosSyncPlatform).toHaveBeenCalledWith(null);
  });

  it("renders the Epic import job card in the section body with its status and Run button", () => {
    renderSection();

    expect(screen.getByText("Epic Games Store import")).toBeVisible();
    expect(
      screen.getByText(/Fetches your Epic Games Store library and matches it to your catalog/),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Run now" })).toBeVisible();
    expect(screen.getByText("Idle")).toBeVisible();
  });

  it("keeps the Epic import job card mounted but hidden while the section is folded", () => {
    renderSection(false);

    // MUI Collapse keeps its children mounted while closed — the card is in
    // the document, just not visible, so assert visibility, not absence.
    // (ByText, unlike ByRole, also finds elements inside a hidden Collapse.)
    expect(screen.getByText("Epic Games Store import")).toBeInTheDocument();
    expect(screen.getByText("Epic Games Store import")).not.toBeVisible();
    expect(screen.getByText("Run now")).not.toBeVisible();
  });

  it("renders no import job card when the job is absent from the list", () => {
    jobsList = [];
    renderSection();

    expect(screen.queryByText("Epic Games Store import")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Run now" })).not.toBeInTheDocument();
  });
});
