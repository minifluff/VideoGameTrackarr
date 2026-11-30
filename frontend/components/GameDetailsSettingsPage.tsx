import RefreshIcon from "@mui/icons-material/Refresh";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import FormControlLabel from "@mui/material/FormControlLabel";
import Switch from "@mui/material/Switch";
import Typography from "@mui/material/Typography";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "react-toastify";
import { updateAppearance, type AppearanceSettings } from "../api/appearance";
import { lookUpPlayerCountsAgain } from "../api/localPlayerCounts";
import { jobsQueryKey, useJobsList } from "../hooks/useJobs";
import { useAppearance } from "../theme/AppearanceProvider";
import { TOAST_OPTIONS } from "../utils/toastOptions";
import { JobCard } from "./JobsSection";

const PLAYERS_FILL_JOB_ID = "players_fill";

// One toggle per GameDetails section, in page order. The label is the section's
// own title, prefixed with Hide to match the appearance hide-menu toggles —
// checked means the section is hidden, on both the toggle and the page.
type GameDetailsHideField =
  | "hideGameDetailsAbout"
  | "hideGameDetailsTags"
  | "hideGameDetailsLibrary"
  | "hideGameDetailsPlayers"
  | "hideGameDetailsAddons"
  | "hideGameDetailsProgress"
  | "hideGameDetailsGuides"
  | "hideGameDetailsNotes";

const SECTION_TOGGLES: { field: GameDetailsHideField; labelKey: string }[] = [
  { field: "hideGameDetailsAbout", labelKey: "settings.gameDetails.hideAbout" },
  { field: "hideGameDetailsTags", labelKey: "settings.gameDetails.hideTags" },
  { field: "hideGameDetailsLibrary", labelKey: "settings.gameDetails.hideLibrary" },
  { field: "hideGameDetailsPlayers", labelKey: "settings.gameDetails.hidePlayers" },
  { field: "hideGameDetailsAddons", labelKey: "settings.gameDetails.hideAddons" },
  { field: "hideGameDetailsProgress", labelKey: "settings.gameDetails.hideProgress" },
  { field: "hideGameDetailsGuides", labelKey: "settings.gameDetails.hideGuides" },
  { field: "hideGameDetailsNotes", labelKey: "settings.gameDetails.hideNotes" },
];

// Settings → Game Details: which sections a game's details page shows, plus the
// Local Player Counts job that used to have this page to itself. The toggles
// save on change like the sync platform pickers (optimistic flip, toast, revert
// on error, disabled while saving); the player-counts card below is moved
// unchanged from LocalPlayerCountsSettingsPage.
const GameDetailsSettingsPage = () => {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const appearance = useAppearance();
  const {
    hideGameDetailsAbout,
    setHideGameDetailsAbout,
    hideGameDetailsTags,
    setHideGameDetailsTags,
    hideGameDetailsLibrary,
    setHideGameDetailsLibrary,
    hideGameDetailsPlayers,
    setHideGameDetailsPlayers,
    hideGameDetailsAddons,
    setHideGameDetailsAddons,
    hideGameDetailsProgress,
    setHideGameDetailsProgress,
    hideGameDetailsGuides,
    setHideGameDetailsGuides,
    hideGameDetailsNotes,
    setHideGameDetailsNotes,
  } = appearance;

  const [values, setValues] = useState<Record<GameDetailsHideField, boolean>>({
    hideGameDetailsAbout,
    hideGameDetailsTags,
    hideGameDetailsLibrary,
    hideGameDetailsPlayers,
    hideGameDetailsAddons,
    hideGameDetailsProgress,
    hideGameDetailsGuides,
    hideGameDetailsNotes,
  });
  // Same `touched` guard as the sync platform pickers: don't let a late
  // appearance load clobber a toggle the user just flipped.
  const touchedRef = useRef(new Set<GameDetailsHideField>());
  useEffect(() => {
    setValues((prev) => {
      const next = { ...prev };
      const fromAppearance: Record<GameDetailsHideField, boolean> = {
        hideGameDetailsAbout,
        hideGameDetailsTags,
        hideGameDetailsLibrary,
        hideGameDetailsPlayers,
        hideGameDetailsAddons,
        hideGameDetailsProgress,
        hideGameDetailsGuides,
        hideGameDetailsNotes,
      };
      for (const toggle of SECTION_TOGGLES) {
        if (!touchedRef.current.has(toggle.field)) {
          next[toggle.field] = fromAppearance[toggle.field];
        }
      }
      return next;
    });
  }, [
    hideGameDetailsAbout,
    hideGameDetailsTags,
    hideGameDetailsLibrary,
    hideGameDetailsPlayers,
    hideGameDetailsAddons,
    hideGameDetailsProgress,
    hideGameDetailsGuides,
    hideGameDetailsNotes,
  ]);

  const [savingField, setSavingField] = useState<GameDetailsHideField | null>(null);
  const save = useMutation({
    mutationFn: (patch: Partial<AppearanceSettings>) => updateAppearance(patch),
  });
  const setters: Record<GameDetailsHideField, (hide: boolean) => void> = {
    hideGameDetailsAbout: setHideGameDetailsAbout,
    hideGameDetailsTags: setHideGameDetailsTags,
    hideGameDetailsLibrary: setHideGameDetailsLibrary,
    hideGameDetailsPlayers: setHideGameDetailsPlayers,
    hideGameDetailsAddons: setHideGameDetailsAddons,
    hideGameDetailsProgress: setHideGameDetailsProgress,
    hideGameDetailsGuides: setHideGameDetailsGuides,
    hideGameDetailsNotes: setHideGameDetailsNotes,
  };

  const handleToggle = async (field: GameDetailsHideField, next: boolean) => {
    if (savingField) return;
    const previous = values[field];
    touchedRef.current.add(field);
    setValues((prev) => ({ ...prev, [field]: next }));
    setSavingField(field);
    try {
      await save.mutateAsync({ [field]: next });
      touchedRef.current.delete(field);
      // Sync the appearance context (and its localStorage) so a game page
      // opened next hides the section without a reload; its fire-and-forget
      // persist re-sends the same value the save just stored.
      setters[field](next);
      toast.success(t("settings.gameDetails.saved"), TOAST_OPTIONS);
    } catch (error) {
      console.error("Error saving game details section visibility:", error);
      touchedRef.current.delete(field);
      setValues((prev) => ({ ...prev, [field]: previous }));
      toast.error(t("settings.gameDetails.saveError"), TOAST_OPTIONS);
    } finally {
      setSavingField(null);
    }
  };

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
          {t("settings.gameDetails.title")}
        </Typography>
      </Box>
      <Card sx={{ maxWidth: 640, mb: 3 }}>
        <CardContent sx={{ p: { xs: 1.5, sm: 2 }, pt: 1 }}>
          <Typography variant="subtitle1" sx={{ mb: 0.5 }}>
            {t("settings.gameDetails.sectionsHeading")}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            {t("settings.gameDetails.sectionsHelp")}
          </Typography>
          {SECTION_TOGGLES.map((toggle) => (
            <Box key={toggle.field}>
              <FormControlLabel
                control={
                  <Switch
                    checked={values[toggle.field]}
                    disabled={savingField !== null}
                    onChange={(event) => handleToggle(toggle.field, event.target.checked)}
                  />
                }
                label={t(toggle.labelKey)}
              />
            </Box>
          ))}
        </CardContent>
      </Card>
      <Box sx={{ mb: 2 }}>
        <Typography variant="h5" component="h2" gutterBottom>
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

export default GameDetailsSettingsPage;
