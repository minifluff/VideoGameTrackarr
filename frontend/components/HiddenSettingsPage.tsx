import { useState } from "react";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import { useSyncAcquiredDates } from "../hooks/useLibrary";
import { useResetEpicImport, useResetGogImport, useResetSteamImport } from "../hooks/useIntegrations";

type ResetStore = "steam" | "gog" | "epic";

const RESET_STORE_NAMES: Record<ResetStore, string> = {
  steam: "Steam",
  gog: "GOG",
  epic: "Epic",
};

// Deliberately unlinked: this page holds one-off maintenance actions that
// don't belong in the sidebar. Reach it directly at /settings-hidden.
const HiddenSettingsPage = () => {
  const { t } = useTranslation();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [updated, setUpdated] = useState<number | null>(null);
  const [error, setError] = useState(false);
  const sync = useSyncAcquiredDates();
  const resetSteam = useResetSteamImport();
  const resetGog = useResetGogImport();
  const resetEpic = useResetEpicImport();
  const [resetStore, setResetStore] = useState<ResetStore | null>(null);
  const [resetResult, setResetResult] = useState<{ store: ResetStore; cleared: number } | null>(
    null
  );
  const [resetError, setResetError] = useState(false);
  const resetPending = resetSteam.isPending || resetGog.isPending || resetEpic.isPending;

  const handleSync = async () => {
    setConfirmOpen(false);
    setError(false);
    try {
      const result = await sync.mutateAsync();
      setUpdated(result.updated);
    } catch {
      setError(true);
    }
  };

  const handleReset = async () => {
    if (!resetStore) return;
    const store = resetStore;
    setResetStore(null);
    setResetError(false);
    setResetResult(null);
    try {
      const mutation =
        store === "steam" ? resetSteam : store === "gog" ? resetGog : resetEpic;
      const result = await mutation.mutateAsync();
      setResetResult({ store, cleared: result.cleared });
    } catch {
      setResetError(true);
    }
  };

  const resetButtons: ResetStore[] = ["steam", "gog", "epic"];

  return (
    <>
      <Box sx={{ mb: 3 }}>
        <Typography variant="h4" component="h1" gutterBottom>
          {t("settings.hidden.title")}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {t("settings.hidden.note")}
        </Typography>
      </Box>
      <Typography variant="h6" component="h2" gutterBottom>
        {t("settings.hidden.syncTitle")}
      </Typography>
      <Typography variant="body2" sx={{ mb: 2 }}>
        {t("settings.hidden.syncDescription")}
      </Typography>
      {updated !== null && (
        <Alert severity="success" sx={{ mb: 2 }}>
          {t("settings.hidden.success", { count: updated })}
        </Alert>
      )}
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {t("settings.hidden.error")}
        </Alert>
      )}
      <Button
        variant="contained"
        onClick={() => setConfirmOpen(true)}
        disabled={sync.isPending}
      >
        {t("settings.hidden.syncButton")}
      </Button>
      <Dialog open={confirmOpen} onClose={() => setConfirmOpen(false)}>
        <DialogTitle>{t("settings.hidden.confirmTitle")}</DialogTitle>
        <DialogContent>
          <DialogContentText>{t("settings.hidden.confirmText")}</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmOpen(false)}>{t("common.cancel")}</Button>
          <Button variant="contained" onClick={handleSync}>
            {t("settings.hidden.sync")}
          </Button>
        </DialogActions>
      </Dialog>

      <Typography variant="h6" component="h2" gutterBottom sx={{ mt: 4 }}>
        {t("settings.hidden.resetTitle")}
      </Typography>
      <Typography variant="body2" sx={{ mb: 2 }}>
        {t("settings.hidden.resetDescription")}
      </Typography>
      {resetResult && (
        <Alert severity="success" sx={{ mb: 2 }}>
          {t("settings.hidden.resetSuccess", {
            store: RESET_STORE_NAMES[resetResult.store],
            count: resetResult.cleared,
          })}
        </Alert>
      )}
      {resetError && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {t("settings.hidden.resetError")}
        </Alert>
      )}
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1 }}>
        {resetButtons.map((store) => (
          <Button
            key={store}
            variant="outlined"
            color="error"
            onClick={() => setResetStore(store)}
            disabled={resetPending}
          >
            {t("settings.hidden.resetButton", { store: RESET_STORE_NAMES[store] })}
          </Button>
        ))}
      </Box>
      <Dialog open={resetStore !== null} onClose={() => setResetStore(null)}>
        <DialogTitle>
          {resetStore &&
            t("settings.hidden.resetConfirmTitle", { store: RESET_STORE_NAMES[resetStore] })}
        </DialogTitle>
        <DialogContent>
          <DialogContentText>
            {resetStore &&
              t("settings.hidden.resetConfirmText", { store: RESET_STORE_NAMES[resetStore] })}
          </DialogContentText>
          {resetStore === "steam" && (
            <DialogContentText sx={{ mt: 1 }}>
              {t("settings.hidden.resetSteamWishlistNote")}
            </DialogContentText>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setResetStore(null)}>{t("common.cancel")}</Button>
          <Button variant="contained" color="error" onClick={handleReset} disabled={resetPending}>
            {t("settings.hidden.reset")}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
};

export default HiddenSettingsPage;
