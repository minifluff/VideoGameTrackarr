import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { toast } from "react-toastify";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { JobSummary } from "../../api/types";
import GameDetailsSettingsPage from "../GameDetailsSettingsPage";

vi.mock("react-toastify", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), dismiss: vi.fn() },
}));

let jobsList: JobSummary[] = [];
vi.mock("../../hooks/useJobs", () => ({
  jobsQueryKey: ["jobs"],
  useJobsList: () => ({ data: jobsList }),
}));
const lookUpAgain = vi.fn(() => Promise.resolve());
vi.mock("../../api/localPlayerCounts", () => ({
  lookUpPlayerCountsAgain: () => lookUpAgain(),
}));
vi.mock("../JobsSection", () => ({
  JobCard: ({ job }: { job: JobSummary }) => <div>Job card: {job.id}</div>,
}));
// The page reads its flags from the appearance context (no provider here, so
// the context defaults: everything shown) and saves through updateAppearance.
const saveAppearance = vi.fn((_patch: unknown): Promise<unknown> => Promise.resolve({}));
vi.mock("../../api/appearance", () => ({
  updateAppearance: (patch: unknown) => saveAppearance(patch),
}));

function playersFillJob(status: JobSummary["run"]["status"]): JobSummary {
  return {
    id: "players_fill",
    run: {
      status,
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
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <GameDetailsSettingsPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

const TOGGLE_LABELS = [
  "Hide About",
  "Hide Tags",
  "Hide Your Library",
  "Hide Players",
  "Hide Add-ons",
  "Hide Progress",
  "Hide Guides & Cheats",
  "Hide Notes",
];

describe("GameDetailsSettingsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    jobsList = [playersFillJob("idle")];
  });

  it("lists one toggle per game details section", () => {
    renderPage();

    expect(
      screen.getByRole("heading", { name: "Game Details Settings" })
    ).toBeInTheDocument();
    for (const label of TOGGLE_LABELS) {
      expect(screen.getByRole("switch", { name: label })).not.toBeChecked();
    }
  });

  it("flips a toggle and saves it", async () => {
    renderPage();

    await userEvent.click(screen.getByRole("switch", { name: "Hide About" }));

    await waitFor(() =>
      expect(saveAppearance).toHaveBeenCalledWith({ hideGameDetailsAbout: true })
    );
    expect(saveAppearance).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("switch", { name: "Hide About" })).toBeChecked();
    expect(toast.success).toHaveBeenCalledWith(
      "Section visibility saved.",
      expect.anything()
    );
  });

  it("disables the toggles while a save is in flight", async () => {
    let resolveSave: (value: unknown) => void = () => {};
    saveAppearance.mockImplementationOnce(
      () =>
        new Promise<unknown>((resolve) => {
          resolveSave = resolve;
        })
    );
    renderPage();

    await userEvent.click(screen.getByRole("switch", { name: "Hide Notes" }));
    expect(screen.getByRole("switch", { name: "Hide Notes" })).toBeDisabled();

    resolveSave({});
    await waitFor(() =>
      expect(screen.getByRole("switch", { name: "Hide Notes" })).toBeEnabled()
    );
  });

  it("reverts the toggle and shows an error when the save fails", async () => {
    saveAppearance.mockRejectedValueOnce(new Error("offline"));
    renderPage();

    const toggle = screen.getByRole("switch", { name: "Hide Guides & Cheats" });
    await userEvent.click(toggle);

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Couldn't save section visibility. Please try again.",
        expect.anything()
      )
    );
    expect(screen.getByRole("switch", { name: "Hide Guides & Cheats" })).not.toBeChecked();
  });

  it("explains where the count comes from and holds the Fill in player counts job", () => {
    renderPage();

    expect(
      screen.getByText(/Where the Players filter's local player count comes from/)
    ).toBeInTheDocument();
    expect(screen.getByText("Job card: players_fill")).toBeInTheDocument();
  });

  it("looks them all up again from its button", async () => {
    renderPage();

    await userEvent.click(screen.getByRole("button", { name: "Look them all up again" }));

    expect(lookUpAgain).toHaveBeenCalledTimes(1);
  });

  it("disables the button while the fill job is running", () => {
    jobsList = [playersFillJob("running")];
    renderPage();

    expect(screen.getByRole("button", { name: "Look them all up again" })).toBeDisabled();
  });

  it("shows nothing to run when the job isn't listed", () => {
    jobsList = [];
    renderPage();

    expect(screen.queryByRole("button", { name: "Look them all up again" })).not.toBeInTheDocument();
    expect(screen.queryByText("Job card: players_fill")).not.toBeInTheDocument();
  });
});
