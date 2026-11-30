import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ThemeProvider } from "@mui/material/styles";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlatformResponse } from "../../api/types";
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
