import { useRef, useState } from "react";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import IconButton from "@mui/material/IconButton";
import TextField from "@mui/material/TextField";
import ArrowDownwardIcon from "@mui/icons-material/ArrowDownward";
import ArrowUpwardIcon from "@mui/icons-material/ArrowUpward";
import FormControl from "@mui/material/FormControl";
import FormControlLabel from "@mui/material/FormControlLabel";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import Switch from "@mui/material/Switch";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import {
  APP_ICON_CHOICES,
  DEFAULT_APP_ICON,
  DEFAULT_APP_TITLE,
  DEFAULT_ICON_SRC,
  DEFAULT_START_PAGE,
  isCustomIconDataUrl,
  useAppearance,
  type StartPage,
} from "../theme/AppearanceProvider";
import { SEED_COLOR_HEX } from "../theme/m3Colors";
import { getNavDestinations } from "../navigation/destinations";
import { effectiveMenuOrder } from "../navigation/menuOrder";
import { NAV_GROUPS } from "../navigation/Sidebar";

const PRESET_COLORS = [
  "#7C4DFF", // default vivid purple
  "#D81B60", // pink
  "#E53935", // red
  "#FB8C00", // orange
  "#FBC02D", // yellow
  "#43A047", // green
  "#00897B", // teal
  "#039BE5", // light blue
  "#3949AB", // indigo
  "#8E24AA", // purple
  "#6D4C41", // brown
  "#546E7A", // blue grey
];

const START_PAGE_OPTIONS = [
  { to: "/", labelKey: "nav.dashboard" },
  { to: "/games", labelKey: "nav.games" },
  { to: "/hardware", labelKey: "nav.hardware" },
  { to: "/events", labelKey: "nav.events" },
  { to: "/achievements", labelKey: "nav.achievements" },
  { to: "/insights", labelKey: "nav.insights" },
] as const;

const AppearanceSection = () => {
  const { t } = useTranslation();
  const {
    accentColor,
    setAccentColor,
    appTitle,
    setAppTitle,
    appIcon,
    setAppIcon,
    hideHardwareMenu,
    setHideHardwareMenu,
    hideDashboardMenu,
    setHideDashboardMenu,
    hideGamesMenu,
    setHideGamesMenu,
    hideToysToLifeMenu,
    setHideToysToLifeMenu,
    hideEventsMenu,
    setHideEventsMenu,
    hideAchievementsMenu,
    setHideAchievementsMenu,
    hideInsightsMenu,
    setHideInsightsMenu,
    hideDisplayModeMenu,
    setHideDisplayModeMenu,
    hidePublicCollectionMenu,
    setHidePublicCollectionMenu,
    startPage,
    setStartPage,
    menuOrder,
    setMenuOrder,
    resetAppearance,
  } = useAppearance();
  const [titleDraft, setTitleDraft] = useState(appTitle);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // The hide switch for each hideable top-level destination, keyed by path
  // so the unified Navigation list below can pair it with that destination's
  // reorder buttons. Settings itself has no switch — hiding it would hide
  // these controls too.
  const hideByPath: Record<
    string,
    { labelKey: string; checked: boolean; onChange: (checked: boolean) => void }
  > = {
    "/": {
      labelKey: "settings.appearance.hideDashboardMenu",
      checked: hideDashboardMenu,
      onChange: setHideDashboardMenu,
    },
    "/games": {
      labelKey: "settings.appearance.hideGamesMenu",
      checked: hideGamesMenu,
      onChange: setHideGamesMenu,
    },
    "/hardware": {
      labelKey: "settings.appearance.hideHardwareMenu",
      checked: hideHardwareMenu,
      onChange: setHideHardwareMenu,
    },
    "/toys-to-life": {
      labelKey: "settings.appearance.hideToysToLifeMenu",
      checked: hideToysToLifeMenu,
      onChange: setHideToysToLifeMenu,
    },
    "/events": {
      labelKey: "settings.appearance.hideEventsMenu",
      checked: hideEventsMenu,
      onChange: setHideEventsMenu,
    },
    "/achievements": {
      labelKey: "settings.appearance.hideAchievementsMenu",
      checked: hideAchievementsMenu,
      onChange: setHideAchievementsMenu,
    },
    "/insights": {
      labelKey: "settings.appearance.hideInsightsMenu",
      checked: hideInsightsMenu,
      onChange: setHideInsightsMenu,
    },
  };

  // The two bottom links aren't part of the reorderable set, so their
  // toggles stay plain rows after the unified list.
  const bottomLinkToggles = [
    {
      labelKey: "settings.appearance.hideDisplayModeMenu",
      checked: hideDisplayModeMenu,
      onChange: setHideDisplayModeMenu,
    },
    {
      labelKey: "settings.appearance.hidePublicCollectionMenu",
      checked: hidePublicCollectionMenu,
      onChange: setHidePublicCollectionMenu,
    },
  ];

  // Every top-level destination in the order the menu currently shows it:
  // the saved order where there is one, the NAV_GROUPS default elsewhere.
  // Labels come from the destinations list itself, so they follow the language.
  const menuOrderPaths = effectiveMenuOrder(
    menuOrder,
    NAV_GROUPS.flatMap((group) => group.items)
  );
  const destinationLabels = new Map(
    getNavDestinations(t).map((destination) => [destination.to, destination.label])
  );

  const moveMenuItem = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= menuOrderPaths.length) return;
    const next = [...menuOrderPaths];
    [next[index], next[target]] = [next[target], next[index]];
    setMenuOrder(next);
  };

  const handleIconUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      return;
    }
    // Limit to 500KB to avoid bloating localStorage/server
    if (file.size > 500 * 1024) {
      alert(t("settings.appearance.iconTooLarge"));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = reader.result as string;
      setAppIcon(dataUrl);
    };
    reader.readAsDataURL(file);
    // Reset input so same file can be selected again
    event.target.value = "";
  };

  const handleTitleBlur = () => {
    if (titleDraft !== appTitle) {
      setAppTitle(titleDraft);
      setTitleDraft(titleDraft.trim() ? titleDraft.trim() : DEFAULT_APP_TITLE);
    }
  };

  const handleTitleKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Enter") {
      (event.target as HTMLInputElement).blur();
    }
  };

  const isCustomized =
    accentColor !== SEED_COLOR_HEX ||
    appTitle !== DEFAULT_APP_TITLE ||
    appIcon !== DEFAULT_APP_ICON ||
    hideHardwareMenu ||
    hideDashboardMenu ||
    hideGamesMenu ||
    hideToysToLifeMenu ||
    hideEventsMenu ||
    hideAchievementsMenu ||
    hideInsightsMenu ||
    hideDisplayModeMenu ||
    hidePublicCollectionMenu ||
    menuOrder.length > 0 ||
    startPage !== DEFAULT_START_PAGE;

  return (
    <Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        {t("settings.appearance.description")}
      </Typography>

      <Typography variant="subtitle2" gutterBottom>
        {t("settings.appearance.accentColor")}
      </Typography>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mb: 1 }}>
        {PRESET_COLORS.map((hex) => (
          <Box
            key={hex}
            role="button"
            tabIndex={0}
            aria-label={hex}
            onClick={() => setAccentColor(hex)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") setAccentColor(hex);
            }}
            sx={{
              width: 36,
              height: 36,
              borderRadius: "50%",
              backgroundColor: hex,
              cursor: "pointer",
              border: (theme) =>
                accentColor.toLowerCase() === hex.toLowerCase()
                  ? `3px solid ${theme.palette.primary.contrastText}`
                  : "3px solid transparent",
              outline: (theme) =>
                accentColor.toLowerCase() === hex.toLowerCase()
                  ? `2px solid ${theme.palette.text.primary}`
                  : "none",
              outlineOffset: 2,
            }}
          />
        ))}
        <Box
          sx={{
            width: 36,
            height: 36,
            borderRadius: "50%",
            cursor: "pointer",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            border: (theme) => `2px dashed ${theme.palette.text.secondary}`,
            fontSize: 20,
            color: "text.secondary",
            position: "relative",
            overflow: "hidden",
          }}
          title={t("settings.appearance.customColor")}
        >
          +
          <input
            type="color"
            value={accentColor}
            onChange={(e) => setAccentColor(e.target.value)}
            aria-label={t("settings.appearance.customColor")}
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              opacity: 0,
              cursor: "pointer",
            }}
          />
        </Box>
      </Box>
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 2 }}>
        {t("settings.appearance.accentColorHelp")}
      </Typography>

      <Typography variant="subtitle2" gutterBottom>
        {t("settings.appearance.appTitle")}
      </Typography>
      <TextField
        value={titleDraft}
        onChange={(e) => setTitleDraft(e.target.value)}
        onBlur={handleTitleBlur}
        onKeyDown={handleTitleKeyDown}
        placeholder={DEFAULT_APP_TITLE}
        fullWidth
        sx={{ maxWidth: 400, mb: 2 }}
        helperText={t("settings.appearance.appTitleHelp")}
      />

      <Typography variant="subtitle2" gutterBottom>
        {t("settings.appearance.appIcon")}
      </Typography>
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 1, mb: 1 }}>
        {APP_ICON_CHOICES.map((icon) => {
          const isSelected = appIcon === icon;
          const isDefault = icon === "default";
          return (
            <Box
              key={icon}
              role="button"
              tabIndex={0}
              aria-label={isDefault ? t("settings.appearance.defaultIcon") : icon}
              onClick={() => setAppIcon(icon)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") setAppIcon(icon);
              }}
              sx={{
                width: 44,
                height: 44,
                borderRadius: 2,
                fontSize: 28,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                backgroundColor: (theme) =>
                  theme.palette.mode === "dark" ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.04)",
                border: (theme) =>
                  isSelected
                    ? `2px solid ${theme.palette.primary.main}`
                    : "2px solid transparent",
              }}
            >
              {isDefault ? (
                <Box component="img" src={DEFAULT_ICON_SRC} alt="" sx={{ width: 32, height: 32 }} />
              ) : (
                icon
              )}
            </Box>
          );
        })}
        {/* Custom uploaded icon preview */}
        {isCustomIconDataUrl(appIcon) && (
          <Box
            role="button"
            tabIndex={0}
            aria-label={t("settings.appearance.customIcon")}
            sx={{
              width: 44,
              height: 44,
              borderRadius: 2,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              cursor: "default",
              backgroundColor: (theme) =>
                theme.palette.mode === "dark" ? "rgba(255,255,255,0.05)" : "rgba(0,0,0,0.04)",
              border: (theme) => `2px solid ${theme.palette.primary.main}`,
            }}
          >
            <Box component="img" src={appIcon} alt="" sx={{ width: 32, height: 32 }} />
          </Box>
        )}
      </Box>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        style={{ display: "none" }}
        onChange={handleIconUpload}
        aria-label={t("settings.appearance.uploadIcon")}
      />
      <Button
        variant="outlined"
        size="small"
        onClick={() => fileInputRef.current?.click()}
        sx={{ mb: 1 }}
      >
        {t("settings.appearance.uploadIcon")}
      </Button>
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 2 }}>
        {t("settings.appearance.appIconHelp")}
      </Typography>

      <Typography variant="subtitle2" gutterBottom>
        {t("settings.appearance.navigationHeading")}
      </Typography>
      {/* One row per destination: its hide switch (Settings has none) and
          its reorder buttons together, in the menu's current order. Hidden
          destinations stay listed here so they can be unhidden or moved. */}
      {menuOrderPaths.map((to, index) => {
        const label = destinationLabels.get(to) ?? to;
        const hide = hideByPath[to];
        return (
          <Box
            key={to}
            sx={{ display: "flex", alignItems: "center", gap: 1, maxWidth: 400 }}
          >
            {hide ? (
              <Switch
                checked={hide.checked}
                onChange={(event) => hide.onChange(event.target.checked)}
                slotProps={{ input: { "aria-label": t(hide.labelKey) } }}
              />
            ) : (
              // No switch for Settings — a same-width spacer keeps its name
              // aligned with the other rows.
              <Box sx={{ width: 58, flexShrink: 0 }} />
            )}
            <Typography variant="body2" sx={{ flexGrow: 1 }}>
              {label}
            </Typography>
            <IconButton
              size="small"
              aria-label={t("settings.appearance.menuOrderMoveUp", { name: label })}
              disabled={index === 0}
              onClick={() => moveMenuItem(index, -1)}
            >
              <ArrowUpwardIcon fontSize="small" />
            </IconButton>
            <IconButton
              size="small"
              aria-label={t("settings.appearance.menuOrderMoveDown", { name: label })}
              disabled={index === menuOrderPaths.length - 1}
              onClick={() => moveMenuItem(index, 1)}
            >
              <ArrowDownwardIcon fontSize="small" />
            </IconButton>
          </Box>
        );
      })}
      {bottomLinkToggles.map((toggle) => (
        <Box key={toggle.labelKey}>
          <FormControlLabel
            control={
              <Switch
                checked={toggle.checked}
                onChange={(event) => toggle.onChange(event.target.checked)}
              />
            }
            label={t(toggle.labelKey)}
          />
        </Box>
      ))}
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 2 }}>
        {t("settings.appearance.hideMenuHelp")}
      </Typography>
      {menuOrder.length > 0 && (
        <Box sx={{ mb: 2 }}>
          <Button variant="outlined" size="small" onClick={() => setMenuOrder([])}>
            {t("settings.appearance.menuOrderReset")}
          </Button>
        </Box>
      )}

      <Typography variant="subtitle2" gutterBottom>
        {t("settings.appearance.startPage")}
      </Typography>
      <FormControl fullWidth sx={{ maxWidth: 400, mb: 1 }}>
        <Select
          value={startPage}
          onChange={(event) => setStartPage(event.target.value as StartPage)}
          aria-label={t("settings.appearance.startPage")}
        >
          {START_PAGE_OPTIONS.map((option) => (
            <MenuItem key={option.to} value={option.to}>
              {t(option.labelKey)}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
      <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 2 }}>
        {t("settings.appearance.startPageHelp")}
      </Typography>

      {isCustomized && (
        <Box>
          <Button variant="outlined" onClick={resetAppearance}>
            {t("settings.appearance.reset")}
          </Button>
        </Box>
      )}
    </Box>
  );
};

export default AppearanceSection;
