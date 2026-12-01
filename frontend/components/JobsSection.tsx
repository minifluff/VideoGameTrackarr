import { useState } from "react";
import ExpandLessIcon from "@mui/icons-material/ExpandLess";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import ReceiptLongIcon from "@mui/icons-material/ReceiptLong";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Collapse from "@mui/material/Collapse";
import Divider from "@mui/material/Divider";
import FormControlLabel from "@mui/material/FormControlLabel";
import IconButton from "@mui/material/IconButton";
import LinearProgress from "@mui/material/LinearProgress";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { toast } from "react-toastify";
import type { ChipProps } from "@mui/material/Chip";
import type { JobRunStatus, JobSummary, ResyncJobResult } from "../api/types";
import { useAcknowledgeJobStatus, useJobsList, useRunJob } from "../hooks/useJobs";
import { useJobScheduleEditor } from "../hooks/useJobScheduleEditor";
import { gameIdentifier } from "../utils/identifiers";
import { TOAST_OPTIONS } from "../utils/toastOptions";
import ExportBackupJobCard from "./ExportBackupJobCard";
import JobLastRunLine from "./JobLastRunLine";
import JobLogsDialog from "./JobLogsDialog";
import JobScheduleControls from "./JobScheduleControls";

// Registering a future job means adding one entry here — job ids on their own aren't good
// UI copy, so a small static display-name lookup is the one manual step the "reusable
// registry" design accepts (see backend/app/services/job_definitions.py's docstring).
const JOB_DISPLAY_KEYS: Record<string, { nameKey: string; descriptionKey: string }> = {
  resync_all: {
    nameKey: "settings.jobs.jobs.resyncAll.name",
    descriptionKey: "settings.jobs.jobs.resyncAll.description",
  },
  resync_games: {
    nameKey: "settings.jobs.jobs.resyncGames.name",
    descriptionKey: "settings.jobs.jobs.resyncGames.description",
  },
  resync_collections: {
    nameKey: "settings.jobs.jobs.resyncCollections.name",
    descriptionKey: "settings.jobs.jobs.resyncCollections.description",
  },
  resync_series: {
    nameKey: "settings.jobs.jobs.resyncSeries.name",
    descriptionKey: "settings.jobs.jobs.resyncSeries.description",
  },
  alternative_names: {
    nameKey: "settings.jobs.jobs.alternativeNames.name",
    descriptionKey: "settings.jobs.jobs.alternativeNames.description",
  },
  steam_import: {
    nameKey: "settings.jobs.jobs.steamImport.name",
    descriptionKey: "settings.jobs.jobs.steamImport.description",
  },
  gog_import: {
    nameKey: "settings.jobs.jobs.gogImport.name",
    descriptionKey: "settings.jobs.jobs.gogImport.description",
  },
  epic_import: {
    nameKey: "settings.jobs.jobs.epicImport.name",
    descriptionKey: "settings.jobs.jobs.epicImport.description",
  },
  players_fill: {
    nameKey: "settings.jobs.jobs.playersFill.name",
    descriptionKey: "settings.jobs.jobs.playersFill.description",
  },
  gog_download: {
    nameKey: "settings.jobs.jobs.gogDownload.name",
    descriptionKey: "settings.jobs.jobs.gogDownload.description",
  },
  itad_refresh: {
    nameKey: "settings.jobs.jobs.itadRefresh.name",
    descriptionKey: "settings.jobs.jobs.itadRefresh.description",
  },
  platprices_refresh: {
    nameKey: "settings.jobs.jobs.platpricesRefresh.name",
    descriptionKey: "settings.jobs.jobs.platpricesRefresh.description",
  },
  nintendo_refresh: {
    nameKey: "settings.jobs.jobs.nintendoRefresh.name",
    descriptionKey: "settings.jobs.jobs.nintendoRefresh.description",
  },
  events_sync: {
    nameKey: "settings.jobs.jobs.eventsSync.name",
    descriptionKey: "settings.jobs.jobs.eventsSync.description",
  },
  export_backup: {
    nameKey: "settings.jobs.jobs.exportBackup.name",
    descriptionKey: "settings.jobs.jobs.exportBackup.description",
  },
};

const STATUS_CHIP_COLOR: Record<JobRunStatus, ChipProps["color"]> = {
  idle: "default",
  running: "info",
  completed: "success",
  failed: "error",
};

// Also used on its own, for a job that lives on its feature's page (Settings → Local Player Counts).
// A job's result is free-form; only one with the usual counts gets the summary and failure
// list, so a job that returns something else can't break the card.
function isResyncJobResult(
  result: Record<string, unknown> | null
): result is ResyncJobResult & Record<string, unknown> {
  return (
    result !== null &&
    typeof result.total === "number" &&
    typeof result.succeeded === "number" &&
    typeof result.failed === "number" &&
    Array.isArray(result.failures)
  );
}

export function JobCard({ job }: { job: JobSummary }) {
  const { t } = useTranslation();
  const runJob = useRunJob();
  const acknowledge = useAcknowledgeJobStatus();
  const schedule = useJobScheduleEditor(job);

  const displayKeys = JOB_DISPLAY_KEYS[job.id];
  const [showFailures, setShowFailures] = useState(false);
  const [logsOpen, setLogsOpen] = useState(false);
  const jobName = displayKeys ? t(displayKeys.nameKey) : job.id;

  const isRunning = job.run.status === "running";
  const result = isResyncJobResult(job.run.result) ? job.run.result : null;

  const handleRun = async () => {
    try {
      await runJob.mutateAsync(job.id);
    } catch (error) {
      console.error(`Error running job ${job.id}:`, error);
      toast.error(t("settings.jobs.runError"), TOAST_OPTIONS);
    }
  };

  const handleDismiss = async () => {
    try {
      await acknowledge.mutateAsync(job.id);
    } catch (error) {
      console.error(`Error dismissing job ${job.id} status:`, error);
    }
  };

  return (
    <Box>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: "center", flexWrap: "wrap" }}>
        <Typography variant="subtitle2">{displayKeys ? t(displayKeys.nameKey) : job.id}</Typography>
        <Chip
          size="small"
          color={STATUS_CHIP_COLOR[job.run.status]}
          label={t(`settings.jobs.status.${job.run.status}`)}
        />
        <FormControlLabel
          control={
            <Switch
              checked={schedule.scheduleEnabled}
              onChange={(event) => void schedule.handleToggle(event.target.checked)}
            />
          }
          label={t("settings.jobs.scheduleEnabledLabel")}
          sx={{ ml: "auto" }}
        />
      </Stack>
      {displayKeys && (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
          {t(displayKeys.descriptionKey)}
        </Typography>
      )}

      <Stack direction="row" spacing={1} useFlexGap sx={{ mt: 1.5, flexWrap: "wrap" }}>
        <Button
          variant="outlined"
          size="small"
          startIcon={<ReceiptLongIcon />}
          onClick={() => setLogsOpen(true)}
        >
          {t("settings.jobs.logs.open")}
        </Button>
        <Button
          variant="outlined"
          size="small"
          startIcon={<PlayArrowIcon />}
          disabled={isRunning}
          onClick={handleRun}
        >
          {t("settings.jobs.runNow")}
        </Button>
      </Stack>
      <JobLogsDialog jobId={job.id} jobName={jobName} open={logsOpen} onClose={() => setLogsOpen(false)} />

      {isRunning && (
        <Box sx={{ mt: 1.5 }}>
          <LinearProgress
            variant={job.run.progress ? "determinate" : "indeterminate"}
            value={
              job.run.progress && job.run.progress.total > 0
                ? (job.run.progress.current / job.run.progress.total) * 100
                : undefined
            }
          />
          {job.run.progress && (
            <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.5 }}>
              {t("settings.jobs.progress", {
                current: job.run.progress.current,
                total: job.run.progress.total,
              })}
            </Typography>
          )}
        </Box>
      )}

      {result && (
        <Box sx={{ mt: 1.5 }}>
          <Alert
            severity={
              job.run.status === "failed" ? "error" : result.failed > 0 ? "warning" : "success"
            }
            action={
              <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
                {result.failed > 0 && (
                  <IconButton
                    size="small"
                    onClick={() => setShowFailures((prev) => !prev)}
                    aria-label={showFailures ? t("common.collapse") : t("common.expand")}
                    aria-expanded={showFailures}
                  >
                    {showFailures ? (
                      <ExpandLessIcon fontSize="small" />
                    ) : (
                      <ExpandMoreIcon fontSize="small" />
                    )}
                  </IconButton>
                )}
                <Button size="small" onClick={handleDismiss}>
                  {t("settings.jobs.dismiss")}
                </Button>
              </Stack>
            }
          >
            {t("settings.jobs.resultSummary", {
              succeeded: result.succeeded,
              failed: result.failed,
              total: result.total,
            })}
          </Alert>
          <Collapse in={showFailures}>
            <Stack spacing={0.5} sx={{ mt: 1, pl: 2 }}>
              {result.failures.map((failure) => (
                <Typography key={failure.gameId} variant="body2" color="text.secondary">
                  {failure.gameUuid ? (
                    <Link
                      to={`/game/${gameIdentifier({
                        slug: failure.gameSlug,
                        uuid: failure.gameUuid,
                        name: failure.gameName,
                      })}`}
                    >
                      {failure.gameName}
                    </Link>
                  ) : (
                    failure.gameName
                  )}
                  : {failure.error}
                </Typography>
              ))}
            </Stack>
          </Collapse>
        </Box>
      )}
      {job.run.status === "failed" && !result && (
        <Alert
          severity="error"
          sx={{ mt: 1.5 }}
          action={
            <Button size="small" onClick={handleDismiss}>
              {t("settings.jobs.dismiss")}
            </Button>
          }
        >
          {job.run.error}
        </Alert>
      )}

      <JobLastRunLine job={job} />

      {schedule.scheduleEnabled && <JobScheduleControls job={job} editor={schedule} />}
    </Box>
  );
}

const EXPORT_BACKUP_JOB_ID = "export_backup";

const JobsSection = () => {
  const { data: jobs } = useJobsList();

  if (!jobs || jobs.length === 0) return null;

  const regularJobs = jobs.filter((job) => job.id !== EXPORT_BACKUP_JOB_ID);
  const exportJob = jobs.find((job) => job.id === EXPORT_BACKUP_JOB_ID);

  return (
    <Stack spacing={3}>
      {regularJobs.map((job, index) => (
        <Box key={job.id}>
          {index > 0 && <Divider sx={{ mb: 3 }} />}
          <JobCard job={job} />
        </Box>
      ))}
      {exportJob && (
        <Box>
          <Divider sx={{ mb: 3 }} />
          <ExportBackupJobCard job={exportJob} />
        </Box>
      )}
    </Stack>
  );
};

export default JobsSection;
