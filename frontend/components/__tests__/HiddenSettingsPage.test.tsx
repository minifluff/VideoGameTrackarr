import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HiddenSettingsPage from "../HiddenSettingsPage";

const mutateAsync = vi.fn().mockResolvedValue({ updated: 2 });
const resetSteamAsync = vi.fn().mockResolvedValue({ cleared: 3 });
const resetGogAsync = vi.fn().mockResolvedValue({ cleared: 1 });
const resetEpicAsync = vi.fn().mockResolvedValue({ cleared: 2 });

vi.mock("../../hooks/useLibrary", () => ({
  useSyncAcquiredDates: () => ({ mutateAsync, isPending: false }),
}));

vi.mock("../../hooks/useIntegrations", () => ({
  useResetSteamImport: () => ({ mutateAsync: resetSteamAsync, isPending: false }),
  useResetGogImport: () => ({ mutateAsync: resetGogAsync, isPending: false }),
  useResetEpicImport: () => ({ mutateAsync: resetEpicAsync, isPending: false }),
}));

describe("HiddenSettingsPage", () => {
  beforeEach(() => {
    mutateAsync.mockClear();
    resetSteamAsync.mockClear();
    resetGogAsync.mockClear();
    resetEpicAsync.mockClear();
  });
  it("asks for confirmation, then syncs acquired dates from the game added date", async () => {
    const user = userEvent.setup();
    render(<HiddenSettingsPage />);

    await user.click(screen.getByRole("button", { name: "Sync acquired dates" }));
    expect(
      screen.getByText(/Every owned copy's Acquired date will be replaced/)
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Sync" }));

    expect(mutateAsync).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("Updated 2 acquired dates")).toBeInTheDocument();
  });

  it("does nothing when the confirmation is cancelled", async () => {
    const user = userEvent.setup();
    render(<HiddenSettingsPage />);

    await user.click(screen.getByRole("button", { name: "Sync acquired dates" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(mutateAsync).not.toHaveBeenCalled();
  });

  it.each([
    ["Steam", resetSteamAsync, "Reset Steam import — deleted 3 sync entries"],
    ["GOG", resetGogAsync, "Reset GOG import — deleted 1 sync entries"],
    ["Epic", resetEpicAsync, "Reset Epic import — deleted 2 sync entries"],
  ] as const)(
    "asks for confirmation, then resets the %s import",
    async (store, resetAsync, successText) => {
      const user = userEvent.setup();
      render(<HiddenSettingsPage />);

      await user.click(screen.getByRole("button", { name: `Reset ${store} import` }));
      expect(
        screen.getByText(/Every .* sync entry will be deleted/)
      ).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Reset" }));

      expect(resetAsync).toHaveBeenCalledTimes(1);
      expect(resetSteamAsync).toHaveBeenCalledTimes(store === "Steam" ? 1 : 0);
      expect(resetGogAsync).toHaveBeenCalledTimes(store === "GOG" ? 1 : 0);
      expect(resetEpicAsync).toHaveBeenCalledTimes(store === "Epic" ? 1 : 0);
      expect(await screen.findByText(successText)).toBeInTheDocument();
    }
  );

  it("warns that the Steam reset also deletes wishlist entries", async () => {
    const user = userEvent.setup();
    render(<HiddenSettingsPage />);

    await user.click(screen.getByRole("button", { name: "Reset Steam import" }));
    expect(
      screen.getByText(/Steam wishlist entries are deleted too/)
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(resetSteamAsync).not.toHaveBeenCalled();
  });

  it("does nothing when a reset confirmation is cancelled", async () => {
    const user = userEvent.setup();
    render(<HiddenSettingsPage />);

    await user.click(screen.getByRole("button", { name: "Reset GOG import" }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(resetGogAsync).not.toHaveBeenCalled();
    expect(resetSteamAsync).not.toHaveBeenCalled();
    expect(resetEpicAsync).not.toHaveBeenCalled();
  });
});
