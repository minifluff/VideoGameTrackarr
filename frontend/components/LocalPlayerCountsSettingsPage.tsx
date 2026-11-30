import RefreshIcon from "@mui/icons-material/Refresh";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Typography from "@mui/material/Typography";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { lookUpPlayerCountsAgain } from "../api/localPlayerCounts";
import { jobsQueryKey, useJobsList } from "../hooks/useJobs";
import { TOAST_OPTIONS } from "../utils/toastOptions";
import { JobCard } from "./JobsSection";

const PLAYERS_FILL_JOB_ID = "players_fill";

// Settings → Local Player Counts: where the Players filter's count comes from, and the job
// that fills in the ones IGDB doesn't have. Upstream put this page behind its Local Player
// Counts lab and its SettingsFrame/SettingsLayout, neither of which this fork has — the
// feature is always on here, the page is a plain fork Card, and the job also stays listed
// on Settings → Jobs like every other fork job. The Look them up again button is the one
// control Jobs can't offer: it re-runs the fill for games already filled in too.
const LocalPlayerCountsSettingsPage = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data: jobs } = useJobsList();
  const job = jobs?.find((candidate) => candidate.id === PLAYERS_FILL_JOB_ID);
  const lookUpAgain = useMutation({
    mutationFn: lookUpPlayerCountsAgain,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: jobsQueryKey }),
    onError: (error) => {
      console.error("Error starting the player count lookup:", error);
      toast.error(t("settings.localPlayerCounts.lookUpAgainError"), TOAST_OPTIONS);
    },
  });
  const running = job?.run.status === "running";

  return (
    <>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          {t("nav.localPlayerCounts")}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {t("settings.localPlayerCounts.description")}
        </Typography>
      </Box>
      <Card sx={{ maxWidth: 640 }}>
        <CardContent sx={{ p: { xs: 1.5, sm: 2 }, pt: 1 }}>
          {job && <JobCard job={job} />}
          {job && (
            <Box sx={{ mt: 2 }}>
              <Typography variant="subtitle1" sx={{ mb: 0.5 }}>
                {t("settings.localPlayerCounts.lookUpAgainHeading")}
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                {t("settings.localPlayerCounts.lookUpAgainHelp")}
              </Typography>
              <Button
                variant="outlined"
                startIcon={<RefreshIcon />}
                disabled={running || lookUpAgain.isPending}
                onClick={() => lookUpAgain.mutate()}
              >
                {t("settings.localPlayerCounts.lookUpAgain")}
              </Button>
            </Box>
          )}
        </CardContent>
      </Card>
    </>
  );
};

export default LocalPlayerCountsSettingsPage;
