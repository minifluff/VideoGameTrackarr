import { lazy } from "react";
import { createBrowserRouter, Navigate } from "react-router-dom";

// Route pages are code-split (React.lazy) so the entry bundle only carries the
// shell + framework — each page (and its page-only dependencies) downloads and
// parses on first navigation to it. The shells wrap their <Outlet/> in a
// <Suspense> boundary with a spinner fallback.
import AppShell from "./AppShell";
const AccessoryDetails = lazy(() => import("./components/AccessoryDetails"));
const AddAccessoryPage = lazy(() => import("./components/AddAccessoryPage"));
const AddDevicePage = lazy(() => import("./components/AddDevicePage"));
const AddGame = lazy(() => import("./components/AddGame"));
const IgdbGamePreviewPage = lazy(() => import("./components/IgdbGamePreviewPage"));
const CollectionPage = lazy(() => import("./components/CollectionPage"));
const CollectionsPage = lazy(() => import("./components/CollectionsPage"));
const ToysToLifePage = lazy(() => import("./components/ToysToLifePage"));
const ToysToLifeLinePage = lazy(() => import("./components/ToysToLifeLinePage"));
const ToysToLifePackDetails = lazy(() => import("./components/ToysToLifePackDetails"));
const BookshelfPage = lazy(() => import("./components/BookshelfPage"));
const ComparePage = lazy(() => import("./components/ComparePage"));
const DashboardPage = lazy(() => import("./components/DashboardPage"));
const DeviceDetails = lazy(() => import("./components/DeviceDetails"));
const DisplayModePage = lazy(() => import("./components/DisplayModePage"));
const DuplicatesPage = lazy(() => import("./components/DuplicatesPage"));
const UnlinkedGamesPage = lazy(() => import("./components/UnlinkedGamesPage"));
const EditAccessoryPage = lazy(() => import("./components/EditAccessoryPage"));
const EditDevicePage = lazy(() => import("./components/EditDevicePage"));
const EditGamePage = lazy(() => import("./components/EditGamePage"));
const EventDetails = lazy(() => import("./components/EventDetails"));
const EventsPage = lazy(() => import("./components/EventsPage"));
const GameDetails = lazy(() => import("./components/GameDetails"));
const GameList = lazy(() => import("./components/GameList"));
const GamesListPage = lazy(() => import("./components/GamesListPage"));
const PlayingGamesPage = lazy(() => import("./components/PlayingGamesPage"));
const WishlistGamesPage = lazy(() => import("./components/WishlistGamesPage"));
const HardwarePage = lazy(() => import("./components/HardwarePage"));
const HardwarePlatformPage = lazy(() => import("./components/HardwarePlatformPage"));
const HardwarePlatformsPage = lazy(() => import("./components/HardwarePlatformsPage"));
const AchievementsPage = lazy(() => import("./components/AchievementsPage"));
const AchievementGamePage = lazy(() => import("./components/AchievementGamePage"));
const InsightsPage = lazy(() => import("./components/InsightsPage"));
const IntegrationsPage = lazy(() => import("./components/IntegrationsPage"));
const MissingAddonsPage = lazy(() => import("./components/MissingAddonsPage"));
import NotFoundPage from "./components/NotFoundPage";
const OrphanedAccessoriesPage = lazy(() => import("./components/OrphanedAccessoriesPage"));
import RouteErrorBoundary from "./components/RouteErrorBoundary";
const SeriesDetailPage = lazy(() => import("./components/SeriesDetailPage"));
const SeriesPage = lazy(() => import("./components/SeriesPage"));
const PlatformPage = lazy(() => import("./components/PlatformPage"));
const PlatformsPage = lazy(() => import("./components/PlatformsPage"));
const About = lazy(() => import("./components/About"));
const EmulationPage = lazy(() => import("./components/EmulationPage"));
const JobsPage = lazy(() => import("./components/JobsPage"));
const GameDetailsSettingsPage = lazy(
  () => import("./components/GameDetailsSettingsPage")
);
const PublicGameDetailsPage = lazy(() => import("./components/PublicGameDetailsPage"));
const PublicGamesListPage = lazy(() => import("./components/PublicGamesListPage"));
const PublicGamesPage = lazy(() => import("./components/PublicGamesPage"));
const PublicBookshelfPage = lazy(() => import("./components/PublicBookshelfPage"));
const PublicHardwarePage = lazy(() => import("./components/PublicHardwarePage"));
const Settings = lazy(() => import("./components/Settings"));
const HiddenSettingsPage = lazy(() => import("./components/HiddenSettingsPage"));
const SaleManagerPage = lazy(() => import("./components/SaleManagerPage"));
const SyncPage = lazy(() => import("./components/SyncPage"));
const RemoveGamesPage = lazy(() => import("./components/RemoveGamesPage"));
const PlayniteSyncPage = lazy(() => import("./components/PlayniteSyncPage"));
const OnSalePage = lazy(() => import("./components/OnSalePage"));
const TagManagerPage = lazy(() => import("./components/TagManagerPage"));
const PlatformManagerPage = lazy(() => import("./components/PlatformManagerPage"));
import PublicShell from "./PublicShell";
import {
  accessoryCrumbs,
  addAccessoryCrumbs,
  addDeviceCrumbs,
  addGameCrumbs,
  igdbPreviewCrumbs,
  collectionCrumbs,
  collectionsCrumbs,
  compareCrumbs,
  dashboardCrumbs,
  deviceDetailCrumbs,
  duplicatesCrumbs,
  editAccessoryCrumbs,
  editDeviceCrumbs,
  editGameCrumbs,
  eventDetailCrumbs,
  eventsCrumbs,
  franchiseCrumbs,
  aboutCrumbs,
  hiddenSettingsCrumbs,
  gameDetailCrumbs,
  gamesCrumbs,
  hardwareCrumbs,
  hardwarePlatformCrumbs,
  hardwarePlatformsCrumbs,
  insightsCrumbs,
  toyCrumbs,
  toysToLifeCrumbs,
  toysToLifeLineCrumbs,
  achievementsCrumbs,
  achievementGameCrumbs,
  integrationsCrumbs,
  jobsCrumbs,
  emulationCrumbs,
  missingAddonsCrumbs,
  notFoundCrumbs,
  onSaleCrumbs,
  orphanedAccessoriesCrumbs,
  unlinkedGamesCrumbs,
  platformCrumbs,
  platformsCrumbs,
  saleManagerCrumbs,
  seriesCrumbs,
  settingsCrumbs,
  syncCrumbs,
  gameDetailsSettingsCrumbs,
  removeGamesCrumbs,
  playniteSyncCrumbs,
  tagManagerCrumbs,
  platformManagerCrumbs,
} from "./navigation/breadcrumbConfig";
import Login from "./pages/Login";
import ProtectedLayout from "./routes/ProtectedLayout";
import { useTranslation } from "react-i18next";

// The AppShell-internal "*" catch-all (a wrong URL, not a crash) — kept inside AppShell so
// the nav/header stay visible, unlike RouteErrorBoundary which renders standalone.
const NotFoundRouteElement = () => {
  const { t } = useTranslation();
  return (
    <NotFoundPage
      title={t("errors.pageNotFoundTitle")}
      message={t("errors.pageNotFoundMessage")}
      actionLabel={t("errors.backToDashboard")}
      actionTo="/"
    />
  );
};

const router = createBrowserRouter([
  // Each top-level branch gets its own errorElement (rather than one shared pathless wrapper
  // route) so a render-time crash lands on this same friendly fallback instead of React
  // Router's raw, unstyled default error screen — regardless of which branch it happened in.
  { path: "/login", element: <Login />, errorElement: <RouteErrorBoundary /> },
  {
    // Deliberately outside ProtectedLayout — no auth check, since access here is gated by
    // the unlisted token in the path instead (see backend/app/api/routes/public.py).
    element: <PublicShell />,
    errorElement: <RouteErrorBoundary />,
    children: [
      { path: "/public/:token/games", element: <PublicGamesPage /> },
      { path: "/public/:token/bookshelf", element: <PublicBookshelfPage /> },
      { path: "/public/:token/games/list", element: <PublicGamesListPage /> },
      { path: "/public/:token/games/:gameId", element: <PublicGameDetailsPage /> },
      { path: "/public/:token/hardware", element: <PublicHardwarePage /> },
    ],
  },
  {
    element: <ProtectedLayout />,
    errorElement: <RouteErrorBoundary />,
    children: [
      {
        element: <AppShell />,
        children: [
          { path: "/", element: <DashboardPage />, handle: { crumbs: dashboardCrumbs } },
          { path: "/display-mode", element: <DisplayModePage /> },
          { path: "/events", element: <EventsPage />, handle: { crumbs: eventsCrumbs } },
          {
            path: "/events/:identifier",
            element: <EventDetails />,
            handle: { crumbs: eventDetailCrumbs },
          },
          { path: "/games", element: <GameList />, handle: { crumbs: gamesCrumbs } },
          { path: "/games/list", element: <GamesListPage />, handle: { crumbs: gamesCrumbs } },
          { path: "/games/bookshelf", element: <BookshelfPage />, handle: { crumbs: gamesCrumbs } },
          { path: "/games/playing", element: <PlayingGamesPage />, handle: { crumbs: gamesCrumbs } },
          { path: "/games/wishlist", element: <WishlistGamesPage />, handle: { crumbs: gamesCrumbs } },
          { path: "/games/add", element: <AddGame />, handle: { crumbs: addGameCrumbs } },
          {
            path: "/games/add/igdb/:igdbId",
            element: <IgdbGamePreviewPage />,
            handle: { crumbs: igdbPreviewCrumbs },
          },
          {
            path: "/game/:identifier",
            element: <GameDetails />,
            handle: { crumbs: gameDetailCrumbs },
          },
          {
            path: "/game/:identifier/edit",
            element: <EditGamePage />,
            handle: { crumbs: editGameCrumbs },
          },
          {
            path: "/addon/:identifier",
            element: <GameDetails />,
            handle: { crumbs: gameDetailCrumbs },
          },
          { path: "/games/series", element: <SeriesPage />, handle: { crumbs: seriesCrumbs } },
          {
            path: "/games/series/:seriesSlug",
            element: <SeriesDetailPage />,
            handle: { crumbs: franchiseCrumbs },
          },
          {
            path: "/games/collections",
            element: <CollectionsPage />,
            handle: { crumbs: collectionsCrumbs },
          },
          {
            path: "/games/collections/:collectionSlug",
            element: <CollectionPage />,
            handle: { crumbs: collectionCrumbs },
          },
          {
            path: "/toys-to-life",
            element: <ToysToLifePage />,
            handle: { crumbs: toysToLifeCrumbs },
          },
          {
            path: "/toys-to-life/:line",
            element: <ToysToLifeLinePage />,
            handle: { crumbs: toysToLifeLineCrumbs },
          },
          {
            path: "/toys-to-life/:line/:pack",
            element: <ToysToLifePackDetails />,
            handle: { crumbs: toyCrumbs },
          },
          {
            path: "/games/platforms",
            element: <PlatformsPage />,
            handle: { crumbs: platformsCrumbs },
          },
          {
            path: "/games/platforms/:platformSlug",
            element: <PlatformPage />,
            handle: { crumbs: platformCrumbs },
          },
          { path: "/hardware", element: <HardwarePage />, handle: { crumbs: hardwareCrumbs } },
          {
            path: "/hardware/platforms",
            element: <HardwarePlatformsPage />,
            handle: { crumbs: hardwarePlatformsCrumbs },
          },
          {
            path: "/hardware/platforms/:platformSlug",
            element: <HardwarePlatformPage />,
            handle: { crumbs: hardwarePlatformCrumbs },
          },
          {
            path: "/hardware/device/add",
            element: <AddDevicePage />,
            handle: { crumbs: addDeviceCrumbs },
          },
          {
            path: "/hardware/accessory/add",
            element: <AddAccessoryPage />,
            handle: { crumbs: addAccessoryCrumbs },
          },
          {
            path: "/hardware/device/:identifier",
            element: <DeviceDetails />,
            handle: { crumbs: deviceDetailCrumbs },
          },
          {
            path: "/hardware/device/:identifier/edit",
            element: <EditDevicePage />,
            handle: { crumbs: editDeviceCrumbs },
          },
          {
            path: "/hardware/accessory/:identifier",
            element: <AccessoryDetails />,
            handle: { crumbs: accessoryCrumbs },
          },
          {
            path: "/hardware/accessory/:identifier/edit",
            element: <EditAccessoryPage />,
            handle: { crumbs: editAccessoryCrumbs },
          },
          { path: "/insights", element: <InsightsPage />, handle: { crumbs: insightsCrumbs } },
          { path: "/achievements", element: <AchievementsPage />, handle: { crumbs: achievementsCrumbs } },
          {
            path: "/achievements/game/:gameId",
            element: <AchievementGamePage />,
            handle: { crumbs: achievementGameCrumbs },
          },
          {
            path: "/insights/duplicates",
            element: <DuplicatesPage />,
            handle: { crumbs: duplicatesCrumbs },
          },
          {
            path: "/insights/missing-addons",
            element: <MissingAddonsPage />,
            handle: { crumbs: missingAddonsCrumbs },
          },
          {
            path: "/insights/orphaned-accessories",
            element: <OrphanedAccessoriesPage />,
            handle: { crumbs: orphanedAccessoriesCrumbs },
          },
          {
            path: "/insights/on-sale",
            element: <OnSalePage />,
            handle: { crumbs: onSaleCrumbs },
          },
          {
            path: "/insights/unlinked-games",
            element: <UnlinkedGamesPage />,
            handle: { crumbs: unlinkedGamesCrumbs },
          },
          { path: "/compare", element: <ComparePage />, handle: { crumbs: compareCrumbs } },
          { path: "/settings", element: <Settings />, handle: { crumbs: settingsCrumbs } },
          {
            path: "/settings/tags",
            element: <TagManagerPage />,
            handle: { crumbs: tagManagerCrumbs },
          },
          {
            path: "/settings/platforms",
            element: <PlatformManagerPage />,
            handle: { crumbs: platformManagerCrumbs },
          },
          { path: "/settings/jobs", element: <JobsPage />, handle: { crumbs: jobsCrumbs } },
          {
            path: "/settings/integrations",
            element: <IntegrationsPage />,
            handle: { crumbs: integrationsCrumbs },
          },
          {
            path: "/settings/emulation",
            element: <EmulationPage />,
            handle: { crumbs: emulationCrumbs },
          },
          {
            path: "/settings/sync",
            element: <SyncPage />,
            handle: { crumbs: syncCrumbs },
          },
          {
            // Old per-store routes now land on the tabbed page, on the matching tab.
            path: "/settings/steam-sync",
            element: <Navigate to="/settings/sync?tab=steam" replace />,
          },
          {
            path: "/settings/gog-sync",
            element: <Navigate to="/settings/sync?tab=gog" replace />,
          },
          {
            path: "/settings/epic-sync",
            element: <Navigate to="/settings/sync?tab=epic" replace />,
          },
          {
            path: "/settings/game-details",
            element: <GameDetailsSettingsPage />,
            handle: { crumbs: gameDetailsSettingsCrumbs },
          },
          {
            // Old per-section route now lands on the Game Details page, which
            // holds the player-counts content below the section toggles.
            path: "/settings/local-player-counts",
            element: <Navigate to="/settings/game-details" replace />,
          },
          {
            path: "/settings/remove-games",
            element: <RemoveGamesPage />,
            handle: { crumbs: removeGamesCrumbs },
          },
          {
            path: "/settings/playnite-sync",
            element: <PlayniteSyncPage />,
            handle: { crumbs: playniteSyncCrumbs },
          },
          {
            path: "/settings/sale-manager",
            element: <SaleManagerPage />,
            handle: { crumbs: saleManagerCrumbs },
          },
          {
            path: "/settings/sale-tracked",
            element: <Navigate to="/settings/sale-manager?tab=tracked" replace />,
          },
          {
            path: "/settings/sales-ignored",
            element: <Navigate to="/settings/sale-manager?tab=ignored" replace />,
          },
          { path: "/settings/about", element: <About />, handle: { crumbs: aboutCrumbs } },
          {
            // Deliberately unlinked from the sidebar — only reachable by typing
            // the address. One-off maintenance actions live here.
            path: "/settings-hidden",
            element: <HiddenSettingsPage />,
            handle: { crumbs: hiddenSettingsCrumbs },
          },
          { path: "*", element: <NotFoundRouteElement />, handle: { crumbs: notFoundCrumbs } },
        ],
      },
    ],
  },
]);

export default router;
