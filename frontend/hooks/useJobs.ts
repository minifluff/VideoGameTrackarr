import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  acknowledgeJobStatus,
  clearJobLogs,
  getJobLog,
  getJobStatus,
  listJobLogs,
  listJobs,
  runJob,
  updateJobSchedule,
} from "../api/jobs";

export const jobsQueryKey = ["jobs"] as const;

// Unlike useRestoreStatus (polled constantly from AppShell for the whole session), this is
// only mounted while Settings' Jobs section is on screen — so it's safe (and kinder to the
// backend) to back off once nothing is running, rather than polling at a constant interval.
export function useJobsList() {
  return useQuery({
    queryKey: jobsQueryKey,
    queryFn: listJobs,
    staleTime: 0,
    refetchInterval: (query) => (query.state.data?.some((job) => job.run.status === "running") ? 3000 : false),
  });
}

// A single job's status. The jobs list endpoint only returns listed jobs, so
// the integration import jobs (listed=False) never appear in it — the status
// endpoint answers for any registered job id, listed or not, which is what
// the Integrations-page job cards read through.
export function useJobStatus(jobId: string) {
  return useQuery({
    queryKey: ["job-status", jobId],
    queryFn: () => getJobStatus(jobId),
    staleTime: 0,
    refetchInterval: (query) => (query.state.data?.run.status === "running" ? 3000 : false),
  });
}

export function useRunJob() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: runJob,
    onSuccess: (_data, jobId) => {
      queryClient.invalidateQueries({ queryKey: jobsQueryKey });
      queryClient.invalidateQueries({ queryKey: ["job-status"] });
      queryClient.invalidateQueries({ queryKey: jobLogsQueryKey(jobId) });
    },
  });
}

// A sync page's entries were fetched once on mount, and nothing else
// invalidates them — so when its import job finishes, the table keeps showing
// the pre-import rows until a manual refresh. Watch the job's running state
// and refetch the given queries the moment it stops running (completed or
// failed — a failed import can still have written new rows). Only the
// running → not-running transition refetches: mounting mid-import, or
// mounting after it already finished, refetches nothing.
export function useInvalidateOnJobFinish(
  isRunning: boolean,
  queryKeys: readonly (readonly unknown[])[]
) {
  const queryClient = useQueryClient();
  const wasRunning = useRef(false);
  // The call sites pass inline literals, so hold the keys in a ref instead of
  // a dep — a fresh array identity every render must not re-run the effect.
  const keysRef = useRef(queryKeys);
  keysRef.current = queryKeys;
  useEffect(() => {
    if (wasRunning.current && !isRunning) {
      for (const queryKey of keysRef.current) {
        void queryClient.invalidateQueries({ queryKey });
      }
    }
    wasRunning.current = isRunning;
  }, [isRunning, queryClient]);
}

export function useAcknowledgeJobStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: acknowledgeJobStatus,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: jobsQueryKey });
      queryClient.invalidateQueries({ queryKey: ["job-status"] });
    },
  });
}

export function useUpdateJobSchedule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      jobId,
      enabled,
      cronExpression,
      timezone,
    }: {
      jobId: string;
      enabled: boolean;
      cronExpression: string | null;
      timezone?: string;
    }) => updateJobSchedule(jobId, { enabled, cronExpression, timezone }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: jobsQueryKey });
      queryClient.invalidateQueries({ queryKey: ["job-status"] });
    },
  });
}

export const jobLogsQueryKey = (jobId: string) => ["jobs", jobId, "logs"] as const;

// Only mounted while a job's Logs dialog is open; polls while a run is in progress so it
// moves from "Running" to its outcome without a reopen.
export function useJobLogs(jobId: string, enabled: boolean) {
  return useQuery({
    queryKey: jobLogsQueryKey(jobId),
    queryFn: () => listJobLogs(jobId),
    enabled,
    staleTime: 0,
    refetchInterval: (query) => (query.state.data?.some((log) => log.status === "running") ? 3000 : false),
  });
}

export function useJobLog(jobId: string, logId: number | null) {
  return useQuery({
    queryKey: [...jobLogsQueryKey(jobId), logId] as const,
    queryFn: () => getJobLog(jobId, logId as number),
    enabled: logId !== null,
    staleTime: 0,
    // A running log's lines are live on the server; follow them until it finishes.
    refetchInterval: (query) => (query.state.data?.status === "running" ? 2000 : false),
  });
}

export function useClearJobLogs() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: clearJobLogs,
    // Prefix match: also refreshes every ["jobs", id, "logs", ...] query.
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: jobsQueryKey });
    },
  });
}
