import { useCallback, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import Box from "@mui/material/Box";
import Collapse from "@mui/material/Collapse";
import FormControlLabel from "@mui/material/FormControlLabel";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import type { MatchAllFilters } from "../api/games";
import type {
  CatalogResyncKind,
  CopyCondition,
  GameCategory,
  GameSortOption,
  GameSummary,
  MediaFormat,
  PlayStatus,
  ReleaseStatus,
  Whereabouts,
} from "../api/types";
import { useCollectionAddons, useCollections, useFranchiseAddons, useFranchises, usePlatformAddons } from "../hooks/useCatalogBrowse";
import { useDebouncedValue } from "../hooks/useDebouncedValue";
import { useGames } from "../hooks/useGames";
import { useLibraryPlatforms } from "../hooks/usePlatforms";
import { useGameModes } from "../hooks/useGameModes";
import { useGenres } from "../hooks/useGenres";
import { useStorefronts } from "../hooks/useStorefronts";
import { useCopyValues } from "../hooks/useLibrary";
import { useTags } from "../hooks/useTags";
import { gameIdentifier } from "../utils/identifiers";
import type { PlatformScope } from "../utils/platformScope";
import { platformDisplayName, platformScopeKey } from "../utils/platformScope";
import { matchesOwnership } from "../utils/ownershipFilter";
import { ALL_KNOWN_STOREFRONTS } from "../utils/storefronts";
import CatalogResyncButton from "./CatalogResyncButton";
import GameCard from "./GameCard";
import GameListToolbar, { TIME_TO_BEAT_OPTIONS, type OwnershipStatus, type TimeToBeatRange } from "./GameListToolbar";
import VirtualGameGrid from "./VirtualGameGrid";
import { usePruneStaleIds, useSessionState } from "../hooks/useSessionState";
import { useLocalPreference } from "../hooks/useLocalPreference";
import { useScrollCollapse } from "../hooks/useScrollCollapse";
import { useAppearance } from "../theme/AppearanceProvider";

const MIN_SEARCH_LENGTH = 3;

function filterByOwnershipAndMissing(
  list: GameSummary[] | undefined,
  ownershipStatuses: OwnershipStatus[],
  ownershipExclude: boolean,
  ownershipMatchAll: boolean | undefined,
  showMissing: boolean,
  showHidden: boolean
): GameSummary[] {
  let result = list ?? [];
  if (ownershipStatuses.length > 0) {
    result = result.filter((game) =>
      matchesOwnership(game, ownershipStatuses, ownershipExclude, ownershipMatchAll)
    );
  }
  if (!showMissing) {
    result = result.filter((game) => game.owned || game.wishlisted);
  }
  // Hidden games stay out of the grid (and the Addons section below) unless
  // Show Hidden is checked in Options — same shared preference as the Games,
  // Bookshelf and List pages.
  if (!showHidden) {
    result = result.filter((game) => !game.hideFromPublic);
  }
  return result;
}

interface CatalogBrowseGridProps {
  kindLabel: string;
  name: string | undefined;
  entityId: number | undefined;
  isLoading: boolean;
  resyncKind?: CatalogResyncKind;
  slug: string | undefined;
  resyncLabel?: string;
  // When set (platform pages), games are scoped to this platform ID via the
  // platformIds filter, and the platform filter is hidden from the toolbar.
  lockedPlatformId?: number;
  // Platform pages only: a PC storefront card's format/storefront (see utils/platformScope.ts).
  platformScope?: PlatformScope;
}

// A sibling of GameList.tsx — same filter-state shape, same GameListToolbar, reused as-is —
// but scoped to one Collection/Series (via requiredCollectionId/requiredFranchiseId on the
// Games fetch, and the dedicated .../addons endpoints for the Addons section) instead of the
// whole library, and with no bulk-selection support (this page has no bulk actions).
const CatalogBrowseGrid = ({
  kindLabel,
  name,
  entityId,
  isLoading,
  resyncKind,
  slug,
  resyncLabel,
  lockedPlatformId,
  platformScope,
}: CatalogBrowseGridProps) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const collapsed = useScrollCollapse();
  const isCollection = resyncKind === "collection";
  const isPlatform = lockedPlatformId !== undefined;
  // Remembered per collection/series/platform for the session, so filters set on one don't
  // carry over to another (see hooks/useSessionState.ts).
  const scopeKey = platformScope?.format ? `.${platformScope.format}.${platformScope.storefront ?? ""}` : "";
  const stateKey = `${isCollection ? "collection" : isPlatform ? "platform" : "series"}.${slug ?? ""}${scopeKey}`;

  const [searchKeyword, setSearchKeyword] = useSessionState(`${stateKey}.searchKeyword`, "");
  const [ownershipStatuses, setOwnershipStatuses] = useSessionState<OwnershipStatus[]>(`${stateKey}.ownershipStatuses`, []);
  const [ownershipExclude, setOwnershipExclude] = useSessionState(`${stateKey}.ownershipExclude`, false);
  const [platformIds, setPlatformIds] = useSessionState<number[]>(`${stateKey}.platformIds`, []);
  const [platformScopes, setPlatformScopes] = useSessionState<string[]>(`${stateKey}.platformScopes`, []);
  const [platformExclude, setPlatformExclude] = useSessionState(`${stateKey}.platformExclude`, false);
  const [tagIds, setTagIds] = useSessionState<number[]>(`${stateKey}.tagIds`, []);
  const [tagExclude, setTagExclude] = useSessionState(`${stateKey}.tagExclude`, false);
  const [genreIds, setGenreIds] = useSessionState<number[]>(`${stateKey}.genreIds`, []);
  const [genreExclude, setGenreExclude] = useSessionState(`${stateKey}.genreExclude`, false);
  const [releaseStatuses, setReleaseStatuses] = useSessionState<ReleaseStatus[]>(`${stateKey}.releaseStatuses`, []);
  const [releaseYearFrom, setReleaseYearFrom] = useSessionState<number | null>(`${stateKey}.releaseYearFrom`, null);
  const [releaseYearTo, setReleaseYearTo] = useSessionState<number | null>(`${stateKey}.releaseYearTo`, null);
  const [localPlayersMin, setLocalPlayersMin] = useSessionState<number | null>(`${stateKey}.localPlayersMin`, null);
  const [onlineMultiplayerOnly, setOnlineMultiplayerOnly] = useSessionState(`${stateKey}.onlineMultiplayerOnly`, false);
  const [coopOnly, setCoopOnly] = useSessionState(`${stateKey}.coopOnly`, false);
  const [timeToBeat, setTimeToBeat] = useSessionState<TimeToBeatRange | null>(`${stateKey}.timeToBeat`, null);
  const [ratingMin, setRatingMin] = useSessionState<number | null>(`${stateKey}.ratingMin`, null);
  const [gameModes, setGameModes] = useSessionState<string[]>(`${stateKey}.gameModes`, []);
  const [gameModeExclude, setGameModeExclude] = useSessionState(`${stateKey}.gameModeExclude`, false);
  const [collectionIds, setCollectionIds] = useSessionState<number[]>(`${stateKey}.collectionIds`, []);
  const [collectionExclude, setCollectionExclude] = useSessionState(`${stateKey}.collectionExclude`, false);
  const [franchiseIds, setFranchiseIds] = useSessionState<number[]>(`${stateKey}.franchiseIds`, []);
  const [franchiseExclude, setFranchiseExclude] = useSessionState(`${stateKey}.franchiseExclude`, false);
  const [gameTypes, setGameTypes] = useSessionState<GameCategory[]>(`${stateKey}.gameTypes`, []);
  const [gameTypeExclude, setGameTypeExclude] = useSessionState(`${stateKey}.gameTypeExclude`, false);
  const [formats, setFormats] = useSessionState<MediaFormat[]>(`${stateKey}.formats`, []);
  const [formatExclude, setFormatExclude] = useSessionState(`${stateKey}.formatExclude`, false);
  const [storefronts, setStorefronts] = useSessionState<string[]>(`${stateKey}.storefronts`, []);
  const [storefrontExclude, setStorefrontExclude] = useSessionState(`${stateKey}.storefrontExclude`, false);
  const [playStatuses, setPlayStatuses] = useSessionState<PlayStatus[]>(`${stateKey}.playStatuses`, []);
  const [playStatusExclude, setPlayStatusExclude] = useSessionState(`${stateKey}.playStatusExclude`, false);
  const [matchAll, setMatchAll] = useSessionState<MatchAllFilters>(`${stateKey}.matchAll`, {});
  const [steelbookOnly, setSteelbookOnly] = useSessionState(`${stateKey}.steelbookOnly`, false);
  const [conditions, setConditions] = useSessionState<CopyCondition[]>(`${stateKey}.conditions`, []);
  const [conditionExclude, setConditionExclude] = useSessionState(`${stateKey}.conditionExclude`, false);
  const [whereabouts, setWhereabouts] = useSessionState<Whereabouts[]>(`${stateKey}.whereabouts`, []);
  const [whereaboutsExclude, setWhereaboutsExclude] = useSessionState(`${stateKey}.whereaboutsExclude`, false);
  const [purchasedFrom, setPurchasedFrom] = useSessionState<string[]>(`${stateKey}.purchasedFrom`, []);
  const [purchasedFromExclude, setPurchasedFromExclude] = useSessionState(`${stateKey}.purchasedFromExclude`, false);
  const [locations, setLocations] = useSessionState<string[]>(`${stateKey}.locations`, []);
  const [locationExclude, setLocationExclude] = useSessionState(`${stateKey}.locationExclude`, false);
  const [sort, setSort] = useSessionState<GameSortOption>(`${stateKey}.sort`, "name_asc");
  // Per-page card size (Options menu) — seeded from the global appearance size.
  const { cardSize: globalCardSize } = useAppearance();
  const [cardSize, setCardSize] = useSessionState(`${stateKey}.cardSize`, globalCardSize);
  // Off by default on Collection/Series pages: the "what's missing" discoveries a
  // Resync (see CatalogResyncButton) catalogues are hidden until the switch is turned
  // on, and the choice sticks across visits (one shared preference for every
  // Collection/Series page, same as the toolbar's switch — both drive this value).
  // Platform pages don't render the switch at all — every game there is already one
  // of your copies.
  const [showMissing, setShowMissing] = useLocalPreference("catalogBrowse.showMissing", false);
  const [includeAddons, setIncludeAddons] = useSessionState(`${stateKey}.includeAddons`, false);
  // "Show Hidden" starts off on every visit — the choice does not stick
  // across visits.
  const [showHidden, setShowHidden] = useState(false);

  const trimmedKeyword = searchKeyword.trim();
  const debouncedKeyword = useDebouncedValue(trimmedKeyword, 500);
  const isSearchActive = debouncedKeyword.length >= MIN_SEARCH_LENGTH;

  const { data: platforms = [], isSuccess: platformsLoaded } = useLibraryPlatforms();
  // Only the Platforms-page cards the library actually has — PC split per storefront the same
  // way — rather than every platform IGDB has ever attached to an imported game.
  const platformOptions = useMemo(
    () =>
      platforms.map((platform) => {
        const scope = { format: platform.format ?? undefined, storefront: platform.storefront ?? undefined };
        return { id: platformScopeKey(platform.id, scope), label: platformDisplayName(platform, scope, t) };
      }),
    [platforms, t]
  );
  const platformIdOptions = useMemo(() => platforms.map((platform) => ({ id: platform.id })), [platforms]);
  // An Insights row still presets plain platformIds; the toolbar edits both as one list of
  // card keys and writes them back as scopes.
  const platformKeys = useMemo(
    () => [...platformIds.map(String), ...platformScopes],
    [platformIds, platformScopes]
  );
  const setPlatformKeys = useCallback(
    (keys: string[]) => {
      setPlatformIds([]);
      setPlatformScopes(keys);
    },
    [setPlatformIds, setPlatformScopes]
  );
  const { data: tags = [], isSuccess: tagsLoaded } = useTags();
  const { data: collections = [], isSuccess: collectionsLoaded } = useCollections();
  const { data: franchises = [], isSuccess: franchisesLoaded } = useFranchises();
  usePruneStaleIds(platformIds, setPlatformIds, platformIdOptions, platformsLoaded);
  usePruneStaleIds(platformScopes, setPlatformScopes, platformOptions, platformsLoaded);
  usePruneStaleIds(tagIds, setTagIds, tags, tagsLoaded);
  usePruneStaleIds(collectionIds, setCollectionIds, collections, collectionsLoaded);
  usePruneStaleIds(franchiseIds, setFranchiseIds, franchises, franchisesLoaded);
  const { data: genres = [], isSuccess: genresLoaded } = useGenres();
  const { data: gameModeOptions = [] } = useGameModes();
  usePruneStaleIds(genreIds, setGenreIds, genres, genresLoaded);
  const { data: realStorefronts = [] } = useStorefronts();
  const storefrontOptions = useMemo(
    () => Array.from(new Set([...ALL_KNOWN_STOREFRONTS, ...realStorefronts])).sort(),
    [realStorefronts]
  );
  const { data: copyValues } = useCopyValues();
  // The values in use on owned copies, plus any already picked (a picked value whose
  // last copy was edited away must stay removable).
  const purchasedFromOptions = useMemo(
    () => Array.from(new Set([...(copyValues?.purchasedFrom ?? []), ...purchasedFrom])).sort(),
    [copyValues, purchasedFrom]
  );
  const locationOptions = useMemo(
    () => Array.from(new Set([...(copyValues?.locations ?? []), ...locations])).sort(),
    [copyValues, locations]
  );

  const effectivePlatformIds = useMemo(
    () => (lockedPlatformId !== undefined ? [lockedPlatformId] : platformIds),
    [lockedPlatformId, platformIds]
  );
  const sharedFilters = useMemo(
    () => ({
      search: isSearchActive ? debouncedKeyword : undefined,
      platformIds: effectivePlatformIds.length > 0 ? effectivePlatformIds : undefined,
      platformScopes: platformScopes.length > 0 ? platformScopes : undefined,
      platformExclude,
      tagIds: tagIds.length > 0 ? tagIds : undefined,
      tagExclude,
      genreIds: genreIds.length > 0 ? genreIds : undefined,
      genreExclude,
      releaseStatuses: releaseStatuses.length > 0 ? releaseStatuses : undefined,
      releaseYearFrom: releaseYearFrom ?? undefined,
      releaseYearTo: releaseYearTo ?? undefined,
      localPlayersMin: localPlayersMin ?? undefined,
      onlineMultiplayerOnly,
      coopOnly,
      timeToBeatMin: TIME_TO_BEAT_OPTIONS.find((option) => option.value === timeToBeat)?.min,
      timeToBeatMax: TIME_TO_BEAT_OPTIONS.find((option) => option.value === timeToBeat)?.max,
      ratingMin: ratingMin ?? undefined,
      gameModes: gameModes.length > 0 ? gameModes : undefined,
      gameModeExclude,
      collectionIds: collectionIds.length > 0 ? collectionIds : undefined,
      collectionExclude,
      franchiseIds: franchiseIds.length > 0 ? franchiseIds : undefined,
      franchiseExclude,
      categories: gameTypes.length > 0 ? gameTypes : undefined,
      categoryExclude: gameTypeExclude,
      formats: formats.length > 0 ? formats : undefined,
      formatExclude,
      storefronts: storefronts.length > 0 ? storefronts : undefined,
      storefrontExclude,
      playStatuses: playStatuses.length > 0 ? playStatuses : undefined,
      playStatusExclude,
      matchAll,
      steelbookOnly,
      purchasedFrom: purchasedFrom.length > 0 ? purchasedFrom : undefined,
      purchasedFromExclude,
      locations: locations.length > 0 ? locations : undefined,
      locationExclude,
      conditions: conditions.length > 0 ? conditions : undefined,
      conditionExclude,
      whereabouts: whereabouts.length > 0 ? whereabouts : undefined,
      whereaboutsExclude,
      sort,
    }),
    [
      isSearchActive,
      debouncedKeyword,
      effectivePlatformIds,
      platformScopes,
      platformExclude,
      tagIds,
      tagExclude,
      genreIds,
      genreExclude,
      releaseStatuses,
      releaseYearFrom,
      releaseYearTo,
      localPlayersMin,
      onlineMultiplayerOnly,
      coopOnly,
      timeToBeat,
      ratingMin,
      gameModes,
      gameModeExclude,
      collectionIds,
      collectionExclude,
      franchiseIds,
      franchiseExclude,
      gameTypes,
      gameTypeExclude,
      formats,
      formatExclude,
      storefronts,
      storefrontExclude,
      playStatuses,
      playStatusExclude,
      matchAll,
      steelbookOnly,
      purchasedFrom,
      purchasedFromExclude,
      locations,
      locationExclude,
      conditions,
      conditionExclude,
      whereabouts,
      whereaboutsExclude,
      sort,
    ]
  );

  const gamesFilters = useMemo(
    () => ({
      ...sharedFilters,
      requiredCollectionId: isCollection ? entityId : undefined,
      requiredFranchiseId: !isCollection && !isPlatform ? entityId : undefined,
      requiredPlatformFormat: isPlatform ? platformScope?.format : undefined,
      requiredPlatformStorefront: isPlatform ? platformScope?.storefront : undefined,
    }),
    [sharedFilters, isCollection, isPlatform, entityId, platformScope?.format, platformScope?.storefront]
  );
  const { data: games, isLoading: isGamesLoading } = useGames(gamesFilters, { enabled: !!entityId });

  const platformAddonFilters = useMemo(
    () => ({
      ...sharedFilters,
      requiredPlatformFormat: platformScope?.format,
      requiredPlatformStorefront: platformScope?.storefront,
    }),
    [sharedFilters, platformScope?.format, platformScope?.storefront]
  );
  const { data: collectionAddons, isLoading: isCollectionAddonsLoading } = useCollectionAddons(
    isCollection ? slug : undefined,
    sharedFilters,
    includeAddons && isCollection
  );
  const { data: franchiseAddons, isLoading: isFranchiseAddonsLoading } = useFranchiseAddons(
    !isCollection && !isPlatform ? slug : undefined,
    sharedFilters,
    includeAddons && !isCollection && !isPlatform
  );
  const { data: platformAddons, isLoading: isPlatformAddonsLoading } = usePlatformAddons(
    isPlatform ? slug : undefined,
    platformAddonFilters,
    includeAddons && isPlatform
  );
  const addons = isCollection ? collectionAddons : isPlatform ? platformAddons : franchiseAddons;
  const isAddonsLoading = isCollection
    ? isCollectionAddonsLoading
    : isPlatform
      ? isPlatformAddonsLoading
      : isFranchiseAddonsLoading;

  const visibleGames = useMemo(
    () => filterByOwnershipAndMissing(games, ownershipStatuses, ownershipExclude, matchAll.ownership, showMissing, showHidden),
    [games, ownershipStatuses, ownershipExclude, matchAll.ownership, showMissing, showHidden]
  );
  const visibleAddons = useMemo(
    () => filterByOwnershipAndMissing(addons, ownershipStatuses, ownershipExclude, matchAll.ownership, showMissing, showHidden),
    [addons, ownershipStatuses, ownershipExclude, matchAll.ownership, showMissing, showHidden]
  );

  const handleGameClick = (game: GameSummary) => navigate(`/game/${gameIdentifier(game)}`);

  return (
    <>
      <Box
        sx={{
          position: "sticky",
          top: { xs: 56, sm: 64 },
          zIndex: (theme) => theme.zIndex.appBar - 1,
          backgroundColor: (theme) => theme.palette.background.default,
          pt: 1,
          pb: 1,
          mb: 2,
        }}
      >
        <Collapse in={!collapsed}>
          <Box sx={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 2, mb: 2 }}>
            <Box>
              <Typography variant="overline" color="text.secondary">
                {kindLabel}
              </Typography>
              <Typography variant="h4" component="h1" gutterBottom>
                {name ?? t("common.loading")}
              </Typography>
              {games !== undefined ? (
                <Typography variant="body2" color="text.secondary">
                  {t(
                    games.length === 1
                      ? "catalog.refCard.gameCountSingular"
                      : "catalog.refCard.gameCountPlural",
                    { count: games.length }
                  )}
                </Typography>
              ) : null}
            </Box>
            {slug && resyncKind && resyncLabel ? (
              <Stack spacing={1} sx={{ alignItems: "flex-end" }}>
                <CatalogResyncButton kind={resyncKind} slug={slug} label={resyncLabel} />
                {!isPlatform ? (
                  <FormControlLabel
                    control={
                      <Switch
                        checked={showMissing}
                        onChange={(event) => setShowMissing(event.target.checked)}
                      />
                    }
                    label={t("catalog.browseGrid.showMissingLabel")}
                    labelPlacement="start"
                  />
                ) : null}
              </Stack>
            ) : null}
          </Box>
        </Collapse>
      {entityId ? (
        <Box sx={{ mb: 3 }}>
          <GameListToolbar
            searchKeyword={searchKeyword}
            onSearchKeywordChange={setSearchKeyword}
            ownershipStatuses={ownershipStatuses}
            onOwnershipStatusesChange={setOwnershipStatuses}
            ownershipExclude={ownershipExclude}
            onOwnershipExcludeChange={setOwnershipExclude}
            platformOptions={platformOptions}
            hidePlatformsField={isPlatform}
            platformKeys={platformKeys}
            onPlatformKeysChange={setPlatformKeys}
            platformExclude={platformExclude}
            onPlatformExcludeChange={setPlatformExclude}
            tagOptions={tags}
            tagIds={tagIds}
            onTagIdsChange={setTagIds}
            tagExclude={tagExclude}
            genreOptions={genres}
            genreIds={genreIds}
            onGenreIdsChange={setGenreIds}
            genreExclude={genreExclude}
            onGenreExcludeChange={setGenreExclude}
            releaseStatuses={releaseStatuses}
            onReleaseStatusesChange={setReleaseStatuses}
            releaseYearFrom={releaseYearFrom}
            onReleaseYearFromChange={setReleaseYearFrom}
            releaseYearTo={releaseYearTo}
            onReleaseYearToChange={setReleaseYearTo}
            localPlayersMin={localPlayersMin}
            onLocalPlayersMinChange={setLocalPlayersMin}
            onlineMultiplayerOnly={onlineMultiplayerOnly}
            onOnlineMultiplayerOnlyChange={setOnlineMultiplayerOnly}
            coopOnly={coopOnly}
            onCoopOnlyChange={setCoopOnly}
            timeToBeat={timeToBeat}
            onTimeToBeatChange={setTimeToBeat}
            ratingMin={ratingMin}
            onRatingMinChange={setRatingMin}
            gameModeOptions={gameModeOptions}
            gameModes={gameModes}
            onGameModesChange={setGameModes}
            gameModeExclude={gameModeExclude}
            onGameModeExcludeChange={setGameModeExclude}
            onTagExcludeChange={setTagExclude}
            collectionOptions={collections}
            collectionIds={collectionIds}
            onCollectionIdsChange={setCollectionIds}
            collectionExclude={collectionExclude}
            onCollectionExcludeChange={setCollectionExclude}
            hideCollectionsField={isCollection}
            franchiseOptions={franchises}
            franchiseIds={franchiseIds}
            onFranchiseIdsChange={setFranchiseIds}
            franchiseExclude={franchiseExclude}
            onFranchiseExcludeChange={setFranchiseExclude}
            hideFranchisesField={!isCollection}
            gameTypes={gameTypes}
            onGameTypesChange={setGameTypes}
            gameTypeExclude={gameTypeExclude}
            onGameTypeExcludeChange={setGameTypeExclude}
            formats={formats}
            onFormatsChange={setFormats}
            formatExclude={formatExclude}
            onFormatExcludeChange={setFormatExclude}
            storefrontOptions={storefrontOptions}
            storefronts={storefronts}
            onStorefrontsChange={setStorefronts}
            storefrontExclude={storefrontExclude}
            onStorefrontExcludeChange={setStorefrontExclude}
            steelbookOnly={steelbookOnly}
            onSteelbookOnlyChange={setSteelbookOnly}
            conditions={conditions}
            onConditionsChange={setConditions}
            conditionExclude={conditionExclude}
            onConditionExcludeChange={setConditionExclude}
            whereabouts={whereabouts}
            onWhereaboutsChange={setWhereabouts}
            whereaboutsExclude={whereaboutsExclude}
            onWhereaboutsExcludeChange={setWhereaboutsExclude}
            purchasedFromOptions={purchasedFromOptions}
            purchasedFrom={purchasedFrom}
            onPurchasedFromChange={setPurchasedFrom}
            purchasedFromExclude={purchasedFromExclude}
            onPurchasedFromExcludeChange={setPurchasedFromExclude}
            locationOptions={locationOptions}
            locations={locations}
            onLocationsChange={setLocations}
            locationExclude={locationExclude}
            onLocationExcludeChange={setLocationExclude}
            sort={sort}
            onSortChange={setSort}
            cardSize={cardSize}
            onCardSizeChange={setCardSize}
            playStatuses={playStatuses}
            onPlayStatusesChange={setPlayStatuses}
            playStatusExclude={playStatusExclude}
            onPlayStatusExcludeChange={setPlayStatusExclude}
            matchAll={matchAll}
            onMatchAllChange={setMatchAll}
            // Every game on a Platform page is already one of your copies.
            showMissing={isPlatform ? undefined : showMissing}
            onShowMissingChange={isPlatform ? undefined : setShowMissing}
            includeAddons={includeAddons}
            onIncludeAddonsChange={setIncludeAddons}
            showHidden={showHidden}
            onShowHiddenChange={setShowHidden}
          />
        </Box>
      ) : null}
      </Box>
      {isLoading || isGamesLoading ? (
        <Paper sx={{ p: 3, textAlign: "center" }}>{t("common.loading")}</Paper>
      ) : includeAddons ? (
        <Stack spacing={4}>
          <Box>
            <Typography variant="h6" gutterBottom>
              {t("catalog.browseGrid.gamesSectionTitle")}
            </Typography>
            {visibleGames.length === 0 ? (
              <Paper sx={{ p: 3, textAlign: "center" }}>
                {t("catalog.browseGrid.emptyMessage", { kind: kindLabel.toLowerCase() })}
              </Paper>
            ) : (
              <VirtualGameGrid
                cardSize={cardSize}
                items={visibleGames}
                getKey={(game) => game.id}
                renderItem={(game) => (
                  <GameCard game={game} context="list" contextFunction={() => handleGameClick(game)} />
                )}
              />
            )}
          </Box>
          <Box>
            <Typography variant="h6" gutterBottom>
              {t("catalog.browseGrid.addonsSectionTitle")}
            </Typography>
            {isAddonsLoading ? (
              <Paper sx={{ p: 3, textAlign: "center" }}>{t("common.loading")}</Paper>
            ) : visibleAddons.length === 0 ? (
              <Paper sx={{ p: 3, textAlign: "center" }}>{t("games.listToolbar.noSearchMatches")}</Paper>
            ) : (
              <VirtualGameGrid
                cardSize={cardSize}
                items={visibleAddons}
                getKey={(addon) => addon.id}
                renderItem={(addon) => (
                  <GameCard game={addon} context="addon" contextFunction={() => handleGameClick(addon)} />
                )}
              />
            )}
          </Box>
        </Stack>
      ) : visibleGames.length === 0 ? (
        <Paper sx={{ p: 3, textAlign: "center" }}>
          {t("catalog.browseGrid.emptyMessage", { kind: kindLabel.toLowerCase() })}
        </Paper>
      ) : (
        <VirtualGameGrid
          cardSize={cardSize}
          items={visibleGames}
          getKey={(game) => game.id}
          renderItem={(game) => (
            <GameCard game={game} context="list" contextFunction={() => handleGameClick(game)} />
          )}
        />
      )}
    </>
  );
};

export default CatalogBrowseGrid;
