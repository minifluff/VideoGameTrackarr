import type { ReactNode } from "react";
import type { TFunction } from "i18next";
import AddIcon from "@mui/icons-material/Add";
import AccountTreeIcon from "@mui/icons-material/AccountTree";
import CableIcon from "@mui/icons-material/Cable";
import CollectionsIcon from "@mui/icons-material/Collections";
import ContentCopyIcon from "@mui/icons-material/ContentCopy";
import DashboardIcon from "@mui/icons-material/Dashboard";
import EmojiEventsIcon from "@mui/icons-material/EmojiEvents";
import EventIcon from "@mui/icons-material/Event";
import ExtensionOffIcon from "@mui/icons-material/ExtensionOff";
import GamesIcon from "@mui/icons-material/Games";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import InfoIcon from "@mui/icons-material/Info";
import InsightsIcon from "@mui/icons-material/Insights";
import LabelIcon from "@mui/icons-material/Label";
import ListIcon from "@mui/icons-material/List";
import LibraryBooksIcon from "@mui/icons-material/LibraryBooks";
import LinkOffIcon from "@mui/icons-material/LinkOff";
import MemoryIcon from "@mui/icons-material/Memory";
import RefreshIcon from "@mui/icons-material/Refresh";
import SellIcon from "@mui/icons-material/Sell";
import LinkIcon from "@mui/icons-material/Link";
import SettingsIcon from "@mui/icons-material/SettingsOutlined";
import SportsEsportsIcon from "@mui/icons-material/SportsEsports";
import SyncIcon from "@mui/icons-material/Sync";
import ToysIcon from "@mui/icons-material/ToysOutlined";
import VisibilityIcon from "@mui/icons-material/Visibility";
import AmiiboIcon from "../icons/AmiiboIcon";
import DisneyInfinityIcon from "../icons/DisneyInfinityIcon";
import LegoDimensionsIcon from "../icons/LegoDimensionsIcon";
import SkylandersIcon from "../icons/SkylandersIcon";

export interface NavSubDestination {
  to: string;
  label: string;
  icon: ReactNode;
  // Renders a divider above this item in the desktop drawer (see NavDrawer.tsx) — for a
  // sub-item that's grouped in the same section but conceptually separate from the rest.
  separatorBefore?: boolean;
}

export interface NavDestination {
  to: string;
  label: string;
  icon: ReactNode;
  // Desktop-drawer-only — see NavDrawer.tsx. Smaller breakpoints rely on each section's
  // own in-page sub-nav (GamesSubNav.tsx/HardwareSubNav.tsx/InsightsSubNav.tsx) instead.
  subItems?: NavSubDestination[];
}

// Single source of truth for the app's top-level destinations — shared by all three
// responsive nav patterns (bottom bar / rail / drawer) so they can never drift apart.
// Takes `t` rather than being a static array so labels stay reactive to language changes;
// call from inside a component with useTranslation()'s t.
export interface NavDestinationOptions {
  // Settings → Appearance: drop destinations from every nav surface
  // (drawer, rail, bottom bar). The pages themselves stay reachable by URL.
  // Settings itself is never hideable — hiding it would hide the toggles too.
  hideDashboardMenu?: boolean;
  hideGamesMenu?: boolean;
  hideToysToLifeMenu?: boolean;
  hideHardwareMenu?: boolean;
  hideEventsMenu?: boolean;
  hideAchievementsMenu?: boolean;
  hideInsightsMenu?: boolean;
}

export function getNavDestinations(t: TFunction, options?: NavDestinationOptions): NavDestination[] {
  const destinations: NavDestination[] = [
    { to: "/", label: t("nav.dashboard"), icon: <DashboardIcon /> },
    {
      to: "/games",
      label: t("nav.games"),
      icon: <GamesIcon />,
      subItems: [
        { to: "/games/add", label: t("nav.addGame"), icon: <AddIcon /> },
        { to: "/games/bookshelf", label: t("nav.bookshelf"), icon: <LibraryBooksIcon /> },
        { to: "/games/list", label: t("nav.gamesList"), icon: <ListIcon /> },
        { to: "/games/playing", label: t("nav.playing"), icon: <SportsEsportsIcon /> },
        { to: "/games/wishlist", label: t("nav.wishlist"), icon: <LabelIcon /> },
        { to: "/games/collections", label: t("nav.collections"), icon: <CollectionsIcon /> },
        { to: "/games/series", label: t("nav.series"), icon: <AccountTreeIcon /> },
        { to: "/games/platforms", label: t("nav.platforms"), icon: <SportsEsportsIcon /> },
      ],
    },
    {
      to: "/toys-to-life",
      label: t("nav.toysToLife"),
      icon: <ToysIcon />,
      subItems: [
        { to: "/toys-to-life/lego-dimensions", label: t("nav.legoDimensions"), icon: <LegoDimensionsIcon /> },
        { to: "/toys-to-life/disney-infinity", label: t("nav.disneyInfinity"), icon: <DisneyInfinityIcon /> },
        { to: "/toys-to-life/amiibo", label: t("nav.amiibo"), icon: <AmiiboIcon /> },
        { to: "/toys-to-life/skylanders", label: t("nav.skylanders"), icon: <SkylandersIcon /> },
      ],
    },
    {
      to: "/hardware",
      label: t("nav.hardware"),
      icon: <MemoryIcon />,
      subItems: [
        { to: "/hardware/device/add", label: t("nav.addDevice"), icon: <AddIcon /> },
        { to: "/hardware/accessory/add", label: t("nav.addAccessory"), icon: <AddIcon /> },
        { to: "/hardware/platforms", label: t("nav.platforms"), icon: <SportsEsportsIcon /> },
      ],
    },
    { to: "/events", label: t("nav.events"), icon: <EventIcon /> },
    {
      // Own system, separate from games: RetroAchievements data, Exophase-style
      // profile layout. No sub-items — the page is one view.
      to: "/achievements",
      label: t("nav.achievements"),
      icon: <EmojiEventsIcon />,
    },
    {
      to: "/insights",
      label: t("nav.insights"),
      icon: <InsightsIcon />,
      subItems: [
        { to: "/insights/duplicates", label: t("nav.duplicates"), icon: <ContentCopyIcon /> },
        { to: "/insights/missing-addons", label: t("nav.missingAddons"), icon: <ExtensionOffIcon /> },
        {
          to: "/insights/orphaned-accessories",
          label: t("nav.orphanedAccessories"),
          icon: <LinkOffIcon />,
        },
        { to: "/insights/on-sale", label: t("nav.onSale"), icon: <SellIcon /> },
        { to: "/insights/unlinked-games", label: t("nav.unlinkedGames"), icon: <LinkIcon /> },
      ],
    },
    {
      to: "/settings",
      label: t("nav.settings"),
      icon: <SettingsIcon />,
      subItems: [
        { to: "/settings/tags", label: t("nav.tagManager"), icon: <LabelIcon /> },
        { to: "/settings/platforms", label: t("nav.platformManager"), icon: <GamesIcon /> },
        { to: "/settings/jobs", label: t("nav.jobs"), icon: <RefreshIcon /> },
        {
          to: "/settings/game-details",
          label: t("nav.gameDetailsSettings"),
          icon: <GroupsOutlinedIcon />,
        },
        { to: "/settings/integrations", label: t("nav.integrations"), icon: <CableIcon /> },
        { to: "/settings/emulation", label: t("nav.emulation"), icon: <SportsEsportsIcon /> },
        {
          to: "/settings/sync",
          label: t("nav.integrationSync"),
          icon: <SyncIcon />,
          separatorBefore: true,
        },
        {
          to: "/settings/sale-manager",
          label: t("nav.saleManager"),
          icon: <VisibilityIcon />,
        },
        {
          to: "/settings/about",
          label: t("nav.about"),
          icon: <InfoIcon />,
          separatorBefore: true,
        },
      ],
    },
  ];
  const hidden = new Set<string>();
  if (options?.hideDashboardMenu) hidden.add("/");
  if (options?.hideGamesMenu) hidden.add("/games");
  if (options?.hideToysToLifeMenu) hidden.add("/toys-to-life");
  if (options?.hideHardwareMenu) hidden.add("/hardware");
  if (options?.hideEventsMenu) hidden.add("/events");
  if (options?.hideAchievementsMenu) hidden.add("/achievements");
  if (options?.hideInsightsMenu) hidden.add("/insights");
  return hidden.size > 0
    ? destinations.filter((destination) => !hidden.has(destination.to))
    : destinations;
}