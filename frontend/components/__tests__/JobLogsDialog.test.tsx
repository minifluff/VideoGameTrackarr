import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import type { JobRunLog, JobRunLogSummary, JobSummary } from "../../api/types";
import { JobCard } from "../JobsSection";

let logsList: JobRunLogSummary[] = [];
let logDetail: JobRunLog | undefined;
const clearSpy = vi.fn(() => Promise.resolve());

vi.mock("../../hooks/useJobs", () => ({
  useJobsList: () => ({ data: [] }),
  useRunJob: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useAcknowledgeJobStatus: () => ({ mutateAsync: vi.fn() }),
  useUpdateJobSchedule: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useJobLogs: () => ({ data: logsList, isLoading: false, isError: false }),
  useJobLog: () => ({ data: logDetail, isLoading: false, isError: false }),
  useClearJobLogs: () => ({ mutateAsync: clearSpy, isPending: false }),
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

function completedLog(id: number): JobRunLogSummary {
  return {
    id,
    trigger: "scheduled",
    status: "completed",
    startedAt: "2026-11-30T23:00:00.000Z",
    finishedAt: "2026-11-30T23:00:02.000Z",
    result: { total: 7, succeeded: 7, failed: 0, pruned: 0 },
    error: null,
  };
}

function renderCard() {
  render(
    <MemoryRouter>
      <JobCard job={idleJob("resync_all")} />
    </MemoryRouter>,
  );
}

describe("JobCard run logs", () => {
  it("shows a Logs button next to Run now", () => {
    renderCard();

    expect(screen.getByRole("button", { name: "Logs" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run now" })).toBeInTheDocument();
  });

  it("lists the newest runs with counts, status, trigger and duration", () => {
    logsList = [completedLog(1)];
    renderCard();

    fireEvent.click(screen.getByRole("button", { name: "Logs" }));

    expect(screen.getByRole("dialog", { name: /Run logs/ })).toBeInTheDocument();
    // The name shows both on the card and in the dialog subtitle.
    expect(screen.getAllByText("Resync Games, Collections & Series")).toHaveLength(2);
    expect(screen.getByText("The newest 25 runs are kept.")).toBeInTheDocument();
    expect(screen.getByText(new Date("2026-11-30T23:00:00.000Z").toLocaleString())).toBeInTheDocument();
    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(screen.getByText("Scheduled")).toBeInTheDocument();
    expect(screen.getByText("total 7 · succeeded 7 · failed 0 · pruned 0")).toBeInTheDocument();
    expect(screen.getByText("2.0s")).toBeInTheDocument();
  });

  it("shows a run's lines when its row is clicked, and goes back", () => {
    logsList = [completedLog(1)];
    logDetail = {
      ...completedLog(1),
      lines: [
        { t: "2026-11-30T23:00:00.000Z", level: "INFO", msg: "Started (on schedule)" },
        { t: "2026-11-30T23:00:02.000Z", level: "INFO", msg: "Completed in 2.0s: 7 total" },
      ],
    };
    renderCard();

    fireEvent.click(screen.getByRole("button", { name: "Logs" }));
    fireEvent.click(screen.getByText(new Date("2026-11-30T23:00:00.000Z").toLocaleString()));

    expect(screen.getByText("Started (on schedule)")).toBeInTheDocument();
    expect(screen.getByText("Completed in 2.0s: 7 total")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByText("The newest 25 runs are kept.")).toBeInTheDocument();
  });

  it("shows the empty state when a job has no runs", () => {
    logsList = [];
    renderCard();

    fireEvent.click(screen.getByRole("button", { name: "Logs" }));

    expect(screen.getByText("No runs logged yet.")).toBeInTheDocument();
  });

  it("asks before clearing and clears on confirm", () => {
    logsList = [completedLog(1)];
    clearSpy.mockClear();
    renderCard();

    fireEvent.click(screen.getByRole("button", { name: "Logs" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear logs" }));

    expect(screen.getByText("Clear logs?")).toBeInTheDocument();
    // MUI hides the background dialog from assistive tech while the confirm is open,
    // so the confirm is the only visible dialog — find it by its title.
    const confirmDialog = screen.getByRole("dialog", { name: "Clear logs?" });
    fireEvent.click(within(confirmDialog).getByRole("button", { name: "Clear logs" }));

    expect(clearSpy).toHaveBeenCalledWith("resync_all");
  });
});
