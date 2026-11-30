import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { JobSummary } from "../../api/types";
import LocalPlayerCountsSettingsPage from "../LocalPlayerCountsSettingsPage";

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
        <LocalPlayerCountsSettingsPage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("LocalPlayerCountsSettingsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    jobsList = [playersFillJob("idle")];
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
