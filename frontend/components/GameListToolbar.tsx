import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import ArrowDropDownIcon from "@mui/icons-material/ArrowDropDown";
import CheckBoxOutlineBlankIcon from "@mui/icons-material/CheckBoxOutlineBlank";
import CheckIcon from "@mui/icons-material/Check";
import ClearIcon from "@mui/icons-material/Clear";
import CloseIcon from "@mui/icons-material/Close";
import DeleteIcon from "@mui/icons-material/Delete";
import DensitySmallIcon from "@mui/icons-material/DensitySmall";
import DoneAllIcon from "@mui/icons-material/DoneAll";
import FilterAltIcon from "@mui/icons-material/FilterAlt";
import GridViewIcon from "@mui/icons-material/GridView";
import LabelIcon from "@mui/icons-material/Label";
import SearchIcon from "@mui/icons-material/Search";
import SortIcon from "@mui/icons-material/Sort";
import TableRowsIcon from "@mui/icons-material/TableRows";
import TimelineIcon from "@mui/icons-material/Timeline";
import TuneIcon from "@mui/icons-material/Tune";
import ViewAgendaIcon from "@mui/icons-material/ViewAgenda";
import VisibilityOffIcon from "@mui/icons-material/VisibilityOff";
import VisibilityIcon from "@mui/icons-material/Visibility";
import ConfirmDialog from "./ConfirmDialog";
import CustomizeFiltersDialog from "./CustomizeFiltersDialog";
import type { GameListView } from "./GameListViews";
import Badge from "@mui/material/Badge";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import ButtonGroup from "@mui/material/ButtonGroup";
import Checkbox from "@mui/material/Checkbox";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Divider from "@mui/material/Divider";
import FormControlLabel from "@mui/material/FormControlLabel";
import Grid from "@mui/material/Grid";
import IconButton from "@mui/material/IconButton";
import InputAdornment from "@mui/material/InputAdornment";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Menu from "@mui/material/Menu";
import MenuItem from "@mui/material/MenuItem";
import Paper from "@mui/material/Paper";
import Slider from "@mui/material/Slider";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import TextField from "@mui/material/TextField";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import type { MatchAllField, MatchAllFilters } from "../api/games";
import { useFilterLayout, type FilterField, type FilterFieldKey } from "../hooks/useFilterLayout";
import { toast } from "react-toastify";
import { TOAST_OPTIONS } from "../utils/toastOptions";
import type {
  CatalogRefSummary,
  CopyCondition,
  GameCategory,
  GameSortOption,
  GenreResponse,
  MediaFormat,
  PlayStatus,
  ReleaseStatus,
  Tag,
  Whereabouts,
} from "../api/types";
import { CONDITIONS, conditionLabelKey } from "../utils/conditions";
import { WHEREABOUTS, whereaboutsLabelKey } from "../utils/whereabouts";
import {
  GAME_SORT_FIELDS,
  gameSortDirection,
  gameSortField,
  makeGameSort,
  pickGameSortField,
} from "../utils/gameSortOptions";
import AutocompleteMultiSelect from "./AutocompleteMultiSelect";
import AutocompleteSelect from "./AutocompleteSelect";
import TagChip from "./TagChip";

// A Games → Platforms card ("Switch", "PC · Steam", ...) as a Platforms filter value — keyed by
// utils/platformScope.ts's platformScopeKey, which is what the backend's platformScope takes.
// Built by the callers from useLibraryPlatforms, the same source as the Platforms page.
export interface PlatformFilterOption {
  id: string;
  label: string;
}

export type OwnershipStatus = "owned" | "wishlisted";

interface OwnershipOption {
  value: OwnershipStatus;
  labelKey: string;
}

const OWNERSHIP_OPTIONS: OwnershipOption[] = [
  { value: "owned", labelKey: "games.listToolbar.filterOwned" },
  { value: "wishlisted", labelKey: "games.listToolbar.filterWishlist" },
];

interface PlayStatusOption {
  value: PlayStatus;
  labelKey: string;
}

// Same order and labels as the progress dialog's status picker (GameProgressSection.tsx).
// "Not set" matches a game with no status on any platform (see
// game_repository._play_status_clause), which includes games with no progress logged at all.
const PLAY_STATUS_OPTIONS: PlayStatusOption[] = [
  { value: "none", labelKey: "progress.statusOptions.none" },
  { value: "not_started", labelKey: "progress.statusOptions.not_started" },
  { value: "backlog", labelKey: "progress.statusOptions.backlog" },
  { value: "playing", labelKey: "progress.statusOptions.playing" },
  { value: "on_hold", labelKey: "progress.statusOptions.on_hold" },
  { value: "endless", labelKey: "progress.statusOptions.endless" },
  { value: "completed", labelKey: "progress.statusOptions.completed" },
  { value: "abandoned", labelKey: "progress.statusOptions.abandoned" },
];

interface ConditionOption {
  value: CopyCondition;
  labelKey: string;
}

// A physical copy's condition, best first — the scale shared with hardware
// (utils/conditions.ts mirrors the backend's CopyCondition).
export const CONDITION_OPTIONS: ConditionOption[] = CONDITIONS.map((value) => ({
  value,
  labelKey: conditionLabelKey(value),
}));

interface WhereaboutsOption {
  value: Whereabouts;
  labelKey: string;
}

export const WHEREABOUTS_OPTIONS: WhereaboutsOption[] = WHEREABOUTS.map((value) => ({
  value,
  labelKey: whereaboutsLabelKey(value),
}));

interface GameTypeOption {
  value: GameCategory;
  label: string;
}

// Mirrors the backend's _BROWSABLE_CATEGORIES (game_repository.py) exactly — the only
// categories the Games list (and this filter) ever shows a row for. Labels stay hardcoded
// English rather than i18n keys, matching this codebase's existing precedent for category
// value labels (ManualGameForm.tsx's CATEGORY_OPTIONS, utils.ts's ADDON_TYPE_LABELS) — only
// the filter's own label/placeholder chrome is translated, same as every other filter here.
export const GAME_TYPE_OPTIONS: GameTypeOption[] = [
  { value: "main_game", label: "Main Game" },
  { value: "bundle", label: "Bundle" },
  { value: "standalone_expansion", label: "Standalone Expansion" },
  { value: "remake", label: "Remake" },
  { value: "remaster", label: "Remaster" },
  { value: "expanded_game", label: "Expanded Game" },
  { value: "port", label: "Port" },
];

// The Games page's view switcher (Options menu): one entry per view, each with its own
// icon. Labels come from games.listView.view_*.
const VIEW_OPTIONS: { value: GameListView; labelKey: string; icon: ReactNode }[] = [
  { value: "covers", labelKey: "games.listView.view_covers", icon: <GridViewIcon /> },
  { value: "table", labelKey: "games.listView.view_table", icon: <TableRowsIcon /> },
  { value: "overview", labelKey: "games.listView.view_overview", icon: <ViewAgendaIcon /> },
  { value: "compact", labelKey: "games.listView.view_compact", icon: <DensitySmallIcon /> },
  { value: "timeline", labelKey: "games.listView.view_timeline", icon: <TimelineIcon /> },
];

interface FormatOption {
  value: MediaFormat;
  label: string;
}

// Mirrors the backend's MediaFormat enum exactly (backend/app/models/library.py) — same
// hardcoded-English-label precedent as GAME_TYPE_OPTIONS above, since this is a fixed enum,
// not free text to look up.
const FORMAT_OPTIONS: FormatOption[] = [
  { value: "physical", label: "Physical" },
  { value: "digital", label: "Digital" },
  { value: "iso", label: "ISO" },
  { value: "rom", label: "ROM" },
  { value: "abandonware", label: "Abandonware" },
  { value: "subscription", label: "Subscription" },
  { value: "other", label: "Other" },
];

interface ReleaseStatusOption {
  value: ReleaseStatus;
  labelKey: string;
}

export const RELEASE_STATUS_OPTIONS: ReleaseStatusOption[] = [
  { value: "released", labelKey: "games.listToolbar.releaseReleased" },
  { value: "upcoming", labelKey: "games.listToolbar.releaseUpcoming" },
];

// "At least N players on one console/screen" — IGDB's offline max, the most a couch can share.
export const LOCAL_PLAYERS_OPTIONS = [1, 2, 3, 4];

export type TimeToBeatRange = "under5" | "5to15" | "15to40" | "over40";

interface TimeToBeatOption {
  value: TimeToBeatRange;
  // Hours on IGDB's main-story estimate; min inclusive, max exclusive (the backend's
  // timeToBeatMin/timeToBeatMax).
  min?: number;
  max?: number;
}

export const TIME_TO_BEAT_OPTIONS: TimeToBeatOption[] = [
  { value: "under5", max: 5 },
  { value: "5to15", min: 5, max: 15 },
  { value: "15to40", min: 15, max: 40 },
  { value: "over40", min: 40 },
];

// IGDB's members rating (igdb_rating), stored 0-100 and shown /10 like the game page.
export const RATING_OPTIONS = [60, 75, 85];

export function timeToBeatLabel(option: TimeToBeatOption, t: TFunction): string {
  if (option.min === undefined) return t("games.listToolbar.timeToBeatUnder", { max: option.max });
  if (option.max === undefined) return t("games.listToolbar.timeToBeatOver", { min: option.min });
  return t("games.listToolbar.timeToBeatBetween", { min: option.min, max: option.max });
}

interface ExcludeCheckboxProps {
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled: boolean;
}

// Shared "Exclude" toggle under every filter — negates that filter's own predicate ("show
// everything except what's selected"), disabled while nothing is selected since there's
// nothing yet to exclude.
const ExcludeCheckbox = ({ checked, onChange, disabled }: ExcludeCheckboxProps) => {
  const { t } = useTranslation();
  return (
    <FormControlLabel
      sx={{ ml: 0 }}
      control={
        <Checkbox
          size="small"
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
        />
      }
      label={t("games.listToolbar.excludeLabel")}
    />
  );
};

interface FilterFieldOptionsProps {
  selectedCount: number;
  exclude: boolean;
  onExcludeChange: (value: boolean) => void;
  // Omitted for Game Types: a game has exactly one, so "all" of two could never match.
  matchAll?: boolean;
  onMatchAllChange?: (value: boolean) => void;
}

// The row under each filter field: Exclude on the left and, where it makes sense, a
// "Match any / Match all" toggle on the right. The toggle stays disabled until two values
// are picked, since "all" of a single value is the same as "any".
const FilterFieldOptions = ({
  selectedCount,
  exclude,
  onExcludeChange,
  matchAll = false,
  onMatchAllChange,
}: FilterFieldOptionsProps) => {
  const { t } = useTranslation();
  return (
    <Stack direction="row" sx={{ alignItems: "center", justifyContent: "space-between", gap: 1 }}>
      <ExcludeCheckbox checked={exclude} onChange={onExcludeChange} disabled={selectedCount === 0} />
      {onMatchAllChange ? (
        <ToggleButtonGroup
          size="small"
          exclusive
          value={matchAll ? "all" : "any"}
          onChange={(_event, value: "any" | "all" | null) => {
            if (value) onMatchAllChange(value === "all");
          }}
          disabled={selectedCount < 2}
          aria-label={t("games.listToolbar.matchModeAriaLabel")}
        >
          <ToggleButton value="any" sx={{ py: 0.25, textTransform: "none" }}>
            {t("games.listToolbar.matchAnyLabel")}
          </ToggleButton>
          <ToggleButton value="all" sx={{ py: 0.25, textTransform: "none" }}>
            {t("games.listToolbar.matchAllLabel")}
          </ToggleButton>
        </ToggleButtonGroup>
      ) : null}
    </Stack>
  );
};

interface GameListToolbarProps {
  searchKeyword: string;
  onSearchKeywordChange: (value: string) => void;
  onSearchSubmit?: () => void;
  ownershipStatuses: OwnershipStatus[];
  onOwnershipStatusesChange: (value: OwnershipStatus[]) => void;
  ownershipExclude: boolean;
  onOwnershipExcludeChange: (value: boolean) => void;
  // Bulk-selection is optional — only the Games page (GameList.tsx) has bulk actions; the
  // Collection/Series detail page reuses this same toolbar for its search+filters but never
  // passes these, so the "select games" icon and the whole selection-mode bar just don't
  // render (see the render body below).
  selectionMode?: boolean;
  selectedCount?: number;
  visibleCount?: number;
  onEnterSelectionMode?: () => void;
  onExitSelectionMode?: () => void;
  // Toggles between selecting and deselecting every visible game — true once every visible
  // game is already selected, so the button (and its icon/tooltip) can reflect which of the
  // two actions a click will actually perform next, rather than always reading "Select all"
  // with no way to tell the two states apart or reverse a select-all.
  allVisibleSelected?: boolean;
  onToggleSelectAll?: () => void;
  // Optional, same "only rendered when provided" pattern as steelbookOnly/showMissing above —
  // only the Games page wires this up. Surfaced as "Tags" in the Remove split button's
  // dropdown (not a standalone button — see the render body below), opening the bulk Tags
  // dialog (ManageTagsDialog), whose own state/data live in GameList.tsx, keeping this
  // toolbar itself generic.
  onManageTagsClick?: () => void;
  onBulkHide?: () => void;
  onBulkUnhide?: () => void;
  onBulkDelete?: () => void;
  platformOptions: PlatformFilterOption[];
  platformKeys: string[];
  onPlatformKeysChange: (value: string[]) => void;
  // Same reasoning as hideCollectionsField below, for a Platform detail page.
  hidePlatformsField?: boolean;
  platformExclude: boolean;
  onPlatformExcludeChange: (value: boolean) => void;
  tagOptions: Tag[];
  tagIds: number[];
  onTagIdsChange: (value: number[]) => void;
  tagExclude: boolean;
  onTagExcludeChange: (value: boolean) => void;
  genreOptions: GenreResponse[];
  genreIds: number[];
  onGenreIdsChange: (value: number[]) => void;
  genreExclude: boolean;
  onGenreExcludeChange: (value: boolean) => void;
  releaseStatuses: ReleaseStatus[];
  onReleaseStatusesChange: (value: ReleaseStatus[]) => void;
  releaseYearFrom: number | null;
  onReleaseYearFromChange: (value: number | null) => void;
  releaseYearTo: number | null;
  onReleaseYearToChange: (value: number | null) => void;
  // The IGDB-backed fields below only ever match games IGDB has data for — a game it knows
  // nothing about (players, length, rating) is left out rather than guessed at.
  localPlayersMin: number | null;
  onLocalPlayersMinChange: (value: number | null) => void;
  onlineMultiplayerOnly: boolean;
  onOnlineMultiplayerOnlyChange: (value: boolean) => void;
  coopOnly: boolean;
  onCoopOnlyChange: (value: boolean) => void;
  timeToBeat: TimeToBeatRange | null;
  onTimeToBeatChange: (value: TimeToBeatRange | null) => void;
  ratingMin: number | null;
  onRatingMinChange: (value: number | null) => void;
  gameModeOptions: string[];
  gameModes: string[];
  onGameModesChange: (value: string[]) => void;
  gameModeExclude: boolean;
  onGameModeExcludeChange: (value: boolean) => void;
  collectionOptions: CatalogRefSummary[];
  collectionIds: number[];
  onCollectionIdsChange: (value: number[]) => void;
  collectionExclude: boolean;
  onCollectionExcludeChange: (value: boolean) => void;
  // Skips rendering just the Collections filter field — for a Collection detail page, which
  // is already hard-scoped to one collection (via CatalogBrowseGrid.tsx's own
  // requiredCollectionId), so this field would be confusingly self-referential there.
  hideCollectionsField?: boolean;
  franchiseOptions: CatalogRefSummary[];
  franchiseIds: number[];
  onFranchiseIdsChange: (value: number[]) => void;
  franchiseExclude: boolean;
  onFranchiseExcludeChange: (value: boolean) => void;
  // Same reasoning as hideCollectionsField, for a Series detail page.
  hideFranchisesField?: boolean;
  gameTypes: GameCategory[];
  onGameTypesChange: (value: GameCategory[]) => void;
  gameTypeExclude: boolean;
  onGameTypeExcludeChange: (value: boolean) => void;
  // Skips rendering the Game Types filter field — for the Missing Addons page, where every
  // item shown is inherently an addon (DLC/expansion/pack), so filtering by "Game Type"
  // (main_game/bundle/etc) would never match anything.
  hideGameTypesField?: boolean;
  formats: MediaFormat[];
  onFormatsChange: (value: MediaFormat[]) => void;
  formatExclude: boolean;
  onFormatExcludeChange: (value: boolean) => void;
  storefrontOptions: string[];
  storefronts: string[];
  onStorefrontsChange: (value: string[]) => void;
  storefrontExclude: boolean;
  onStorefrontExcludeChange: (value: boolean) => void;
  // Optional — only the Games page and a Collection/Series detail page (both backed by
  // GameFilterParams' steelbookOnly) pass these; rendered in the Filter tab only when
  // provided. The Missing Addons page doesn't: a not-yet-owned addon has no LibraryItem to
  // check a Steelbook flag against. A plain toggle, not a multi-select with its own Exclude
  // checkbox like every field above — a copy either is or isn't a Steelbook, and "off"
  // already means "don't filter on this," so there's no meaningful third "exclude
  // Steelbooks" state worth a second control for a single boolean.
  steelbookOnly?: boolean;
  onSteelbookOnlyChange?: (value: boolean) => void;
  // Optional like steelbookOnly — only pages whose copies can carry these pass them
  // (Games list, Collection/Series detail); the Missing Addons page doesn't, since an
  // unowned addon has no copy to describe. Options for Purchased from / Location are
  // the values in use on owned copies (GET /api/copy-values via the caller).
  conditions?: CopyCondition[];
  onConditionsChange?: (value: CopyCondition[]) => void;
  conditionExclude?: boolean;
  onConditionExcludeChange?: (value: boolean) => void;
  whereabouts?: Whereabouts[];
  onWhereaboutsChange?: (value: Whereabouts[]) => void;
  whereaboutsExclude?: boolean;
  onWhereaboutsExcludeChange?: (value: boolean) => void;
  purchasedFromOptions?: string[];
  purchasedFrom?: string[];
  onPurchasedFromChange?: (value: string[]) => void;
  purchasedFromExclude?: boolean;
  onPurchasedFromExcludeChange?: (value: boolean) => void;
  locationOptions?: string[];
  locations?: string[];
  onLocationsChange?: (value: string[]) => void;
  locationExclude?: boolean;
  onLocationExcludeChange?: (value: boolean) => void;
  playStatuses: PlayStatus[];
  onPlayStatusesChange: (value: PlayStatus[]) => void;
  playStatusExclude: boolean;
  onPlayStatusExcludeChange: (value: boolean) => void;
  // Every field's Any/All choice in one map (see api/games.ts's MatchAllFilters), rather
  // than another value/onChange prop pair per field.
  matchAll: MatchAllFilters;
  onMatchAllChange: (value: MatchAllFilters) => void;
  sort: GameSortOption;
  onSortChange: (value: GameSortOption) => void;
  // Per-page card size — GameList and CatalogBrowseGrid pass their own session-scoped
  // value. When absent (e.g. Missing Addons), no Options button renders and grids keep
  // the global size.
  cardSize?: number;
  onCardSizeChange?: (size: number) => void;
  // Optional like showHidden — only the Games page passes these; rendered in the
  // Options menu as a View section (one MenuItem per view, each with its own icon)
  // when provided. Other pages keep their covers grid and no View section.
  view?: GameListView;
  onViewChange?: (view: GameListView) => void;
  // Optional like showMissing — only the Games page passes these; rendered in
  // the Options menu right under the card size slider when provided. Hidden
  // games (hide_from_public) stay out of the grid unless this is checked.
  showHidden?: boolean;
  onShowHiddenChange?: (value: boolean) => void;
  // Optional like includeAddons below — the Games page never shows a still-undiscovered
  // "what's missing" game at all (see GameList.tsx), so it has no use for this toggle either;
  // same for the Missing Addons page (it's already inherently "what's missing"). Either
  // Sort and toggles render inline in the filter grid when neither is passed.
  showMissing?: boolean;
  onShowMissingChange?: (value: boolean) => void;
  // Only the Collection/Series detail page passes these — rendered in the More tab right
  // under Show Missing only when provided.
  includeAddons?: boolean;
  onIncludeAddonsChange?: (value: boolean) => void;
}

// Sticky-feeling toolbar (rendered once, above the virtualized grid) that swaps between
// two rows depending on mode: search + a Filters & Sort button normally, or a contextual
// selection action bar once the user has entered bulk-select mode.
const GameListToolbar = ({
  searchKeyword,
  onSearchKeywordChange,
  onSearchSubmit,
  ownershipStatuses,
  onOwnershipStatusesChange,
  ownershipExclude,
  onOwnershipExcludeChange,
  selectionMode = false,
  selectedCount = 0,
  visibleCount = 0,
  onEnterSelectionMode,
  onExitSelectionMode = () => {},
  allVisibleSelected = false,
  onToggleSelectAll = () => {},
  onManageTagsClick,
  onBulkHide,
  onBulkUnhide,
  onBulkDelete = () => {},
  platformOptions,
  hidePlatformsField = false,
  platformKeys,
  onPlatformKeysChange,
  platformExclude,
  onPlatformExcludeChange,
  tagOptions,
  tagIds,
  onTagIdsChange,
  tagExclude,
  onTagExcludeChange,
  genreOptions,
  genreIds,
  onGenreIdsChange,
  genreExclude,
  onGenreExcludeChange,
  releaseStatuses,
  onReleaseStatusesChange,
  releaseYearFrom,
  onReleaseYearFromChange,
  releaseYearTo,
  onReleaseYearToChange,
  localPlayersMin,
  onLocalPlayersMinChange,
  onlineMultiplayerOnly,
  onOnlineMultiplayerOnlyChange,
  coopOnly,
  onCoopOnlyChange,
  timeToBeat,
  onTimeToBeatChange,
  ratingMin,
  onRatingMinChange,
  gameModeOptions,
  gameModes,
  onGameModesChange,
  gameModeExclude,
  onGameModeExcludeChange,
  collectionOptions,
  collectionIds,
  onCollectionIdsChange,
  collectionExclude,
  onCollectionExcludeChange,
  hideCollectionsField = false,
  franchiseOptions,
  franchiseIds,
  onFranchiseIdsChange,
  franchiseExclude,
  onFranchiseExcludeChange,
  hideFranchisesField = false,
  gameTypes,
  onGameTypesChange,
  gameTypeExclude,
  onGameTypeExcludeChange,
  hideGameTypesField = false,
  formats,
  onFormatsChange,
  formatExclude,
  onFormatExcludeChange,
  storefrontOptions,
  storefronts,
  onStorefrontsChange,
  storefrontExclude,
  onStorefrontExcludeChange,
  steelbookOnly,
  onSteelbookOnlyChange,
  conditions = [],
  onConditionsChange,
  conditionExclude = false,
  onConditionExcludeChange,
  whereabouts = [],
  onWhereaboutsChange,
  whereaboutsExclude = false,
  onWhereaboutsExcludeChange,
  purchasedFromOptions = [],
  purchasedFrom = [],
  onPurchasedFromChange,
  purchasedFromExclude = false,
  onPurchasedFromExcludeChange,
  locationOptions = [],
  locations = [],
  onLocationsChange,
  locationExclude = false,
  onLocationExcludeChange,
  playStatuses,
  onPlayStatusesChange,
  playStatusExclude,
  onPlayStatusExcludeChange,
  matchAll,
  onMatchAllChange,
  sort,
  onSortChange,
  cardSize,
  onCardSizeChange,
  view,
  onViewChange,
  showHidden,
  onShowHiddenChange,
  showMissing,
  onShowMissingChange,
  includeAddons,
  onIncludeAddonsChange,
}: GameListToolbarProps) => {
  const { t } = useTranslation();
  const allPlaceholder = t("games.listToolbar.allOption");
  const selectedTags = tagOptions.filter((tag) => tagIds.includes(tag.id));
  const selectedGenres = genreOptions.filter((genre) => genreIds.includes(genre.id));
  const selectedGameModes = gameModeOptions.filter((mode) => gameModes.includes(mode));
  const selectedPlatforms = platformOptions.filter((platform) => platformKeys.includes(platform.id));
  const selectedReleaseStatuses = RELEASE_STATUS_OPTIONS.filter((option) =>
    releaseStatuses.includes(option.value)
  );
  const selectedCollections = collectionOptions.filter((collection) =>
    collectionIds.includes(collection.id)
  );
  const selectedFranchises = franchiseOptions.filter((franchise) =>
    franchiseIds.includes(franchise.id)
  );
  const selectedGameTypes = GAME_TYPE_OPTIONS.filter((option) => gameTypes.includes(option.value));
  const selectedFormats = FORMAT_OPTIONS.filter((option) => formats.includes(option.value));
  const selectedOwnershipStatuses = OWNERSHIP_OPTIONS.filter((option) =>
    ownershipStatuses.includes(option.value)
  );
  const selectedPlayStatuses = PLAY_STATUS_OPTIONS.filter((option) =>
    playStatuses.includes(option.value)
  );
  const selectedConditions = CONDITION_OPTIONS.filter((option) => conditions.includes(option.value));
  const selectedWhereabouts = WHEREABOUTS_OPTIONS.filter((option) =>
    whereabouts.includes(option.value)
  );
  const matchAllProps = (field: MatchAllField) => ({
    matchAll: Boolean(matchAll[field]),
    onMatchAllChange: (value: boolean) => onMatchAllChange({ ...matchAll, [field]: value }),
  });
  const showStorefrontFilter = formats.includes("digital");
  const activeFilterCount =
    ownershipStatuses.length +
    platformKeys.length +
    tagIds.length +
    genreIds.length +
    gameModes.length +
    collectionIds.length +
    franchiseIds.length +
    gameTypes.length +
    formats.length +
    storefronts.length +
    playStatuses.length +
    releaseStatuses.length +
    (releaseYearFrom !== null ? 1 : 0) +
    (releaseYearTo !== null ? 1 : 0) +
    (localPlayersMin !== null ? 1 : 0) +
    (onlineMultiplayerOnly ? 1 : 0) +
    (coopOnly ? 1 : 0) +
    (timeToBeat !== null ? 1 : 0) +
    (ratingMin !== null ? 1 : 0) +
    (steelbookOnly ? 1 : 0) +
    conditions.length +
    whereabouts.length +
    purchasedFrom.length +
    locations.length;
  const hasActiveFilters = activeFilterCount > 0;
  // Icon-only Sort button, so its tooltip carries the current sort instead of a
  // generic label — otherwise there's no way to tell what the list is sorted by
  // without opening the menu.
  const currentSortField = GAME_SORT_FIELDS.find((option) => option.field === gameSortField(sort));
  const sortDirection = gameSortDirection(sort);
  const sortTooltip = currentSortField
    ? `${t(currentSortField.labelKey)} (${t(sortDirection === "asc" ? "games.listView.sortAscending" : "games.listView.sortDescending")})`
    : t("games.listToolbar.sortByLabel");

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [customizeFiltersOpen, setCustomizeFiltersOpen] = useState(false);
  const { layout: filterLayout, save: saveFilterLayout } = useFilterLayout();
  const [sortMenuAnchor, setSortMenuAnchor] = useState<HTMLElement | null>(null);
  const [optionsMenuAnchor, setOptionsMenuAnchor] = useState<HTMLElement | null>(null);

  // The Remove split button's dropdown (currently just "Tags") — anchored to the whole
  // ButtonGroup (via buttonGroupRef), not just the small arrow segment, so the menu below
  // can match its full width/left/right bounds instead of hugging the arrow alone.
  const [bulkActionsMenuOpen, setBulkActionsMenuOpen] = useState(false);
  const [confirmRemoveOpen, setConfirmRemoveOpen] = useState(false);
  const buttonGroupRef = useRef<HTMLDivElement>(null);

  // Storefront only makes sense once Digital is one of the selected Formats — if Digital
  // gets deselected while a storefront filter is still set, clear it rather than leaving a
  // hidden filter silently affecting results.
  useEffect(() => {
    if (!showStorefrontFilter && (storefronts.length > 0 || storefrontExclude)) {
      onStorefrontsChange([]);
      onStorefrontExcludeChange(false);
    }
  }, [
    showStorefrontFilter,
    storefronts.length,
    storefrontExclude,
    onStorefrontsChange,
    onStorefrontExcludeChange,
  ]);

  // Each filter field's dialog cell, keyed so the dialog renders them in the saved
  // layout order instead of a fixed order. Moved verbatim from the dialog grid below.
  const filterFieldNodes: Record<FilterFieldKey, ReactNode> = {
    toggles: (
      onShowMissingChange || onIncludeAddonsChange ? (
        <Grid size={{ xs: 12, sm: 6 }}>
          <Stack spacing={0.5}>
            {onShowMissingChange ? (
              <FormControlLabel
                control={
                  <Switch
                    checked={Boolean(showMissing)}
                    onChange={(event) => onShowMissingChange(event.target.checked)}
                  />
                }
                label={t("games.listToolbar.showMissingLabel")}
              />
            ) : null}
            {onIncludeAddonsChange ? (
              <FormControlLabel
                control={
                  <Switch
                    checked={Boolean(includeAddons)}
                    onChange={(event) => onIncludeAddonsChange(event.target.checked)}
                  />
                }
                label={t("catalog.browseGrid.includeAddonsLabel")}
              />
            ) : null}
          </Stack>
        </Grid>
      ) : null
    ),
    gameType: (
      !hideGameTypesField ? (
        <Grid size={{ xs: 12, sm: 6 }}>
          <Stack spacing={0.5}>
            <AutocompleteMultiSelect<GameTypeOption>
              label={t("games.listToolbar.gameTypeLabel")}
              options={GAME_TYPE_OPTIONS}
              value={selectedGameTypes}
              onChange={(newValue) =>
                onGameTypesChange(newValue.map((option) => option.value))
              }
              getOptionLabel={(option) => option.label}
              isOptionEqualToValue={(option, val) => option.value === val.value}
              placeholder={allPlaceholder}
              fullWidth
            />
            <FilterFieldOptions
              selectedCount={gameTypes.length}
              exclude={gameTypeExclude}
              onExcludeChange={onGameTypeExcludeChange}
            />
          </Stack>
        </Grid>
      ) : null
    ),
    tags: (
      <Grid size={{ xs: 12, sm: 6 }}>
        <Stack spacing={0.5}>
          <AutocompleteMultiSelect<Tag>
            label={t("games.listToolbar.tagLabel")}
            options={tagOptions}
            value={selectedTags}
            onChange={(newValue) => onTagIdsChange(newValue.map((tag) => tag.id))}
            getOptionLabel={(option) => option.name}
            isOptionEqualToValue={(option, val) => option.id === val.id}
            placeholder={allPlaceholder}
            fullWidth
            renderValue={(tagsValue, getItemProps) =>
              tagsValue.map((tag, index) => {
                const { key, ...itemProps } = getItemProps({ index });
                return <TagChip key={key} tag={tag} {...itemProps} />;
              })
            }
          />
          <FilterFieldOptions
            selectedCount={tagIds.length}
            exclude={tagExclude}
            onExcludeChange={onTagExcludeChange}
            {...matchAllProps("tag")}
          />
        </Stack>
      </Grid>
    ),
    genres: (
      <Grid size={{ xs: 12, sm: 6 }}>
        <Stack spacing={0.5}>
          <AutocompleteMultiSelect<GenreResponse>
            label={t("games.listToolbar.genreLabel")}
            options={genreOptions}
            value={selectedGenres}
            onChange={(newValue) =>
              onGenreIdsChange(newValue.map((genre) => genre.id))
            }
            getOptionLabel={(option) => option.name}
            isOptionEqualToValue={(option, val) => option.id === val.id}
            placeholder={allPlaceholder}
            fullWidth
          />
          <FilterFieldOptions
            selectedCount={genreIds.length}
            exclude={genreExclude}
            onExcludeChange={onGenreExcludeChange}
            {...matchAllProps("genre")}
          />
        </Stack>
      </Grid>
    ),
    gameModes: (
      <Grid size={{ xs: 12, sm: 6 }}>
        <Stack spacing={0.5}>
          <AutocompleteMultiSelect<string>
            label={t("games.listToolbar.gameModeLabel")}
            options={gameModeOptions}
            value={selectedGameModes}
            onChange={onGameModesChange}
            getOptionLabel={(option) => option}
            isOptionEqualToValue={(option, val) => option === val}
            placeholder={allPlaceholder}
            fullWidth
          />
          <FilterFieldOptions
            selectedCount={gameModes.length}
            exclude={gameModeExclude}
            onExcludeChange={onGameModeExcludeChange}
            {...matchAllProps("gameMode")}
          />
        </Stack>
      </Grid>
    ),
    ownership: (
      <Grid size={{ xs: 12, sm: 6 }}>
        <Stack spacing={0.5}>
          <AutocompleteMultiSelect<OwnershipOption>
            label={t("games.listToolbar.ownershipLabel")}
            options={OWNERSHIP_OPTIONS}
            value={selectedOwnershipStatuses}
            onChange={(newValue) =>
              onOwnershipStatusesChange(newValue.map((option) => option.value))
            }
            getOptionLabel={(option) => t(option.labelKey)}
            isOptionEqualToValue={(option, val) => option.value === val.value}
            placeholder={allPlaceholder}
            fullWidth
          />
          <FilterFieldOptions
            selectedCount={ownershipStatuses.length}
            exclude={ownershipExclude}
            onExcludeChange={onOwnershipExcludeChange}
            {...matchAllProps("ownership")}
          />
        </Stack>
      </Grid>
    ),
    playStatus: (
      <Grid size={{ xs: 12, sm: 6 }}>
        <Stack spacing={0.5}>
          <AutocompleteMultiSelect<PlayStatusOption>
            label={t("games.listToolbar.playStatusLabel")}
            options={PLAY_STATUS_OPTIONS}
            value={selectedPlayStatuses}
            onChange={(newValue) =>
              onPlayStatusesChange(newValue.map((option) => option.value))
            }
            getOptionLabel={(option) => t(option.labelKey)}
            isOptionEqualToValue={(option, val) => option.value === val.value}
            placeholder={allPlaceholder}
            fullWidth
          />
          <FilterFieldOptions
            selectedCount={playStatuses.length}
            exclude={playStatusExclude}
            onExcludeChange={onPlayStatusExcludeChange}
            {...matchAllProps("playStatus")}
          />
        </Stack>
      </Grid>
    ),
    platforms: (
      !hidePlatformsField ? (
      <Grid size={{ xs: 12, sm: 6 }}>
        <Stack spacing={0.5}>
          <AutocompleteMultiSelect<PlatformFilterOption>
            label={t("games.listToolbar.consoleLabel")}
            options={platformOptions}
            value={selectedPlatforms}
            onChange={(newValue) =>
              onPlatformKeysChange(newValue.map((platform) => platform.id))
            }
            getOptionLabel={(option) => option.label}
            isOptionEqualToValue={(option, val) => option.id === val.id}
            placeholder={allPlaceholder}
            fullWidth
          />
          <FilterFieldOptions
            selectedCount={platformKeys.length}
            exclude={platformExclude}
            onExcludeChange={onPlatformExcludeChange}
            {...matchAllProps("platform")}
          />
        </Stack>
      </Grid>
      ) : null
    ),
    release: (
      <Grid size={{ xs: 12, sm: 6 }}>
        <Stack spacing={1.5}>
          {/* No Exclude/All row: a game is either out or not, so "not released" is
              already the other option. */}
          <AutocompleteMultiSelect<ReleaseStatusOption>
            label={t("games.listToolbar.releaseStatusLabel")}
            options={RELEASE_STATUS_OPTIONS}
            value={selectedReleaseStatuses}
            onChange={(newValue) =>
              onReleaseStatusesChange(newValue.map((option) => option.value))
            }
            getOptionLabel={(option) => t(option.labelKey)}
            isOptionEqualToValue={(option, val) => option.value === val.value}
            placeholder={allPlaceholder}
            fullWidth
          />
          <Stack direction="row" spacing={1}>
            <TextField
              label={t("games.listToolbar.releaseYearFromLabel")}
              type="number"
              value={releaseYearFrom ?? ""}
              onChange={(event) =>
                onReleaseYearFromChange(event.target.value ? Number(event.target.value) : null)
              }
              slotProps={{ htmlInput: { min: 1950, max: 2100 } }}
              fullWidth
            />
            <TextField
              label={t("games.listToolbar.releaseYearToLabel")}
              type="number"
              value={releaseYearTo ?? ""}
              onChange={(event) =>
                onReleaseYearToChange(event.target.value ? Number(event.target.value) : null)
              }
              slotProps={{ htmlInput: { min: 1950, max: 2100 } }}
              fullWidth
            />
          </Stack>
        </Stack>
      </Grid>
    ),
    localPlayers: (
      <Grid size={{ xs: 12, sm: 6 }}>
        <AutocompleteSelect<number>
          label={t("games.listToolbar.localPlayersLabel")}
          options={LOCAL_PLAYERS_OPTIONS}
          value={localPlayersMin}
          onChange={onLocalPlayersMinChange}
          getOptionLabel={(option) =>
            t("games.listToolbar.localPlayersOption", { count: option })
          }
          placeholder={allPlaceholder}
          fullWidth
        />
      </Grid>
    ),
    onlineMultiplayer: (
      <Grid size={{ xs: 12, sm: 6 }}>
        <FormControlLabel
          control={
            <Switch
              checked={onlineMultiplayerOnly}
              onChange={(event) => onOnlineMultiplayerOnlyChange(event.target.checked)}
            />
          }
          label={t("games.listToolbar.onlineMultiplayerOnlyLabel")}
        />
      </Grid>
    ),
    coop: (
      <Grid size={{ xs: 12, sm: 6 }}>
        <FormControlLabel
          control={
            <Switch
              checked={coopOnly}
              onChange={(event) => onCoopOnlyChange(event.target.checked)}
            />
          }
          label={t("games.listToolbar.coopOnlyLabel")}
        />
      </Grid>
    ),
    timeToBeat: (
      <Grid size={{ xs: 12, sm: 6 }}>
        <AutocompleteSelect<TimeToBeatOption>
          label={t("games.listToolbar.timeToBeatLabel")}
          options={TIME_TO_BEAT_OPTIONS}
          value={TIME_TO_BEAT_OPTIONS.find((option) => option.value === timeToBeat) ?? null}
          onChange={(option) => onTimeToBeatChange(option?.value ?? null)}
          getOptionLabel={(option) => timeToBeatLabel(option, t)}
          isOptionEqualToValue={(option, val) => option.value === val.value}
          placeholder={allPlaceholder}
          fullWidth
        />
      </Grid>
    ),
    rating: (
      <Grid size={{ xs: 12, sm: 6 }}>
        <AutocompleteSelect<number>
          label={t("games.listToolbar.ratingLabel")}
          options={RATING_OPTIONS}
          value={ratingMin}
          onChange={onRatingMinChange}
          getOptionLabel={(option) =>
            t("games.listToolbar.ratingOption", { min: option / 10 })
          }
          placeholder={allPlaceholder}
          fullWidth
        />
      </Grid>
    ),
    formats: (
      <Grid size={{ xs: 12, sm: 6 }}>
        <Stack spacing={0.5}>
          <AutocompleteMultiSelect<FormatOption>
            label={t("games.listToolbar.formatLabel")}
            options={FORMAT_OPTIONS}
            value={selectedFormats}
            onChange={(newValue) =>
              onFormatsChange(newValue.map((option) => option.value))
            }
            getOptionLabel={(option) => option.label}
            isOptionEqualToValue={(option, val) => option.value === val.value}
            placeholder={allPlaceholder}
            fullWidth
          />
          <FilterFieldOptions
            selectedCount={formats.length}
            exclude={formatExclude}
            onExcludeChange={onFormatExcludeChange}
            {...matchAllProps("format")}
          />
        </Stack>
      </Grid>
    ),
    storefronts: (
      showStorefrontFilter ? (
        <Grid size={{ xs: 12, sm: 6 }}>
          <Stack spacing={0.5}>
            <AutocompleteMultiSelect<string>
              label={t("games.listToolbar.storefrontLabel")}
              options={storefrontOptions}
              value={storefronts}
              onChange={onStorefrontsChange}
              getOptionLabel={(option) => option}
              isOptionEqualToValue={(option, val) => option === val}
              placeholder={allPlaceholder}
              fullWidth
            />
            <FilterFieldOptions
              selectedCount={storefronts.length}
              exclude={storefrontExclude}
              onExcludeChange={onStorefrontExcludeChange}
              {...matchAllProps("storefront")}
            />
          </Stack>
        </Grid>
      ) : null
    ),
    collections: (
      !hideCollectionsField ? (
        <Grid size={{ xs: 12, sm: 6 }}>
          <Stack spacing={0.5}>
            <AutocompleteMultiSelect<CatalogRefSummary>
              label={t("games.listToolbar.collectionLabel")}
              options={collectionOptions}
              value={selectedCollections}
              onChange={(newValue) =>
                onCollectionIdsChange(newValue.map((collection) => collection.id))
              }
              getOptionLabel={(option) => option.name}
              isOptionEqualToValue={(option, val) => option.id === val.id}
              placeholder={allPlaceholder}
              fullWidth
            />
            <FilterFieldOptions
              selectedCount={collectionIds.length}
              exclude={collectionExclude}
              onExcludeChange={onCollectionExcludeChange}
              {...matchAllProps("collection")}
            />
          </Stack>
        </Grid>
      ) : null
    ),
    franchises: (
      !hideFranchisesField ? (
        <Grid size={{ xs: 12, sm: 6 }}>
          <Stack spacing={0.5}>
            <AutocompleteMultiSelect<CatalogRefSummary>
              label={t("games.listToolbar.seriesLabel")}
              options={franchiseOptions}
              value={selectedFranchises}
              onChange={(newValue) =>
                onFranchiseIdsChange(newValue.map((franchise) => franchise.id))
              }
              getOptionLabel={(option) => option.name}
              isOptionEqualToValue={(option, val) => option.id === val.id}
              placeholder={allPlaceholder}
              fullWidth
            />
            <FilterFieldOptions
              selectedCount={franchiseIds.length}
              exclude={franchiseExclude}
              onExcludeChange={onFranchiseExcludeChange}
              {...matchAllProps("franchise")}
            />
          </Stack>
        </Grid>
      ) : null
    ),
    steelbookOnly: (
      onSteelbookOnlyChange ? (
        <Grid size={{ xs: 12, sm: 6 }}>
          <FormControlLabel
            control={
              <Switch
                checked={Boolean(steelbookOnly)}
                onChange={(event) => onSteelbookOnlyChange(event.target.checked)}
              />
            }
            label={t("games.listToolbar.steelbookOnlyLabel")}
          />
        </Grid>
      ) : null
    ),
    condition: (
      onConditionsChange && onConditionExcludeChange ? (
        <Grid size={{ xs: 12, sm: 6 }}>
          <Stack spacing={0.5}>
            <AutocompleteMultiSelect<ConditionOption>
              label={t("games.listToolbar.conditionLabel")}
              options={CONDITION_OPTIONS}
              value={selectedConditions}
              onChange={(newValue) => onConditionsChange(newValue.map((option) => option.value))}
              getOptionLabel={(option) => t(option.labelKey)}
              isOptionEqualToValue={(option, val) => option.value === val.value}
              placeholder={allPlaceholder}
              fullWidth
            />
            <FilterFieldOptions
              selectedCount={conditions.length}
              exclude={conditionExclude}
              onExcludeChange={onConditionExcludeChange}
              {...matchAllProps("condition")}
            />
          </Stack>
        </Grid>
      ) : null
    ),
    whereabouts: (
      onWhereaboutsChange && onWhereaboutsExcludeChange ? (
        <Grid size={{ xs: 12, sm: 6 }}>
          <Stack spacing={0.5}>
            <AutocompleteMultiSelect<WhereaboutsOption>
              label={t("games.listToolbar.whereaboutsLabel")}
              options={WHEREABOUTS_OPTIONS}
              value={selectedWhereabouts}
              onChange={(newValue) => onWhereaboutsChange(newValue.map((option) => option.value))}
              getOptionLabel={(option) => t(option.labelKey)}
              isOptionEqualToValue={(option, val) => option.value === val.value}
              placeholder={allPlaceholder}
              fullWidth
            />
            <FilterFieldOptions
              selectedCount={whereabouts.length}
              exclude={whereaboutsExclude}
              onExcludeChange={onWhereaboutsExcludeChange}
              {...matchAllProps("whereabouts")}
            />
          </Stack>
        </Grid>
      ) : null
    ),
    purchasedFrom: (
      onPurchasedFromChange && onPurchasedFromExcludeChange ? (
        <Grid size={{ xs: 12, sm: 6 }}>
          <Stack spacing={0.5}>
            <AutocompleteMultiSelect<string>
              label={t("games.listToolbar.purchasedFromLabel")}
              options={purchasedFromOptions}
              value={purchasedFrom}
              onChange={onPurchasedFromChange}
              getOptionLabel={(option) => option}
              isOptionEqualToValue={(option, val) => option === val}
              placeholder={allPlaceholder}
              fullWidth
            />
            <FilterFieldOptions
              selectedCount={purchasedFrom.length}
              exclude={purchasedFromExclude}
              onExcludeChange={onPurchasedFromExcludeChange}
              {...matchAllProps("purchasedFrom")}
            />
          </Stack>
        </Grid>
      ) : null
    ),
    location: (
      onLocationsChange && onLocationExcludeChange ? (
        <Grid size={{ xs: 12, sm: 6 }}>
          <Stack spacing={0.5}>
            <AutocompleteMultiSelect<string>
              label={t("games.listToolbar.locationLabel")}
              options={locationOptions}
              value={locations}
              onChange={onLocationsChange}
              getOptionLabel={(option) => option}
              isOptionEqualToValue={(option, val) => option === val}
              placeholder={allPlaceholder}
              fullWidth
            />
            <FilterFieldOptions
              selectedCount={locations.length}
              exclude={locationExclude}
              onExcludeChange={onLocationExcludeChange}
              {...matchAllProps("location")}
            />
          </Stack>
        </Grid>
      ) : null
    ),
  };

  // The filter dialog's fields, in saved-layout terms: which label each row shows in
  // the Customize dialog, and whether this page renders it at all (hide flags and
  // optional callbacks differ per page — Games list, catalog browse, Missing Addons).
  const filterFieldDefs: Record<FilterFieldKey, { label: string; applicable: boolean }> = {
    toggles: {
      label: t("games.listToolbar.customize.togglesLabel"),
      applicable: Boolean(onShowMissingChange) || Boolean(onIncludeAddonsChange),
    },
    gameType: { label: t("games.listToolbar.gameTypeLabel"), applicable: !hideGameTypesField },
    tags: { label: t("games.listToolbar.tagLabel"), applicable: true },
    genres: { label: t("games.listToolbar.genreLabel"), applicable: true },
    gameModes: { label: t("games.listToolbar.gameModeLabel"), applicable: true },
    localPlayers: { label: t("games.listToolbar.localPlayersLabel"), applicable: true },
    onlineMultiplayer: {
      label: t("games.listToolbar.onlineMultiplayerOnlyLabel"),
      applicable: true,
    },
    coop: { label: t("games.listToolbar.coopOnlyLabel"), applicable: true },
    timeToBeat: { label: t("games.listToolbar.timeToBeatLabel"), applicable: true },
    rating: { label: t("games.listToolbar.ratingLabel"), applicable: true },
    ownership: { label: t("games.listToolbar.ownershipLabel"), applicable: true },
    playStatus: { label: t("games.listToolbar.playStatusLabel"), applicable: true },
    platforms: { label: t("games.listToolbar.consoleLabel"), applicable: !hidePlatformsField },
    release: { label: t("games.listToolbar.releaseStatusLabel"), applicable: true },
    formats: { label: t("games.listToolbar.formatLabel"), applicable: true },
    storefronts: { label: t("games.listToolbar.storefrontLabel"), applicable: showStorefrontFilter },
    collections: { label: t("games.listToolbar.collectionLabel"), applicable: !hideCollectionsField },
    franchises: { label: t("games.listToolbar.seriesLabel"), applicable: !hideFranchisesField },
    steelbookOnly: {
      label: t("games.listToolbar.steelbookOnlyLabel"),
      applicable: onSteelbookOnlyChange !== undefined,
    },
    condition: {
      label: t("games.listToolbar.conditionLabel"),
      applicable: onConditionsChange !== undefined,
    },
    whereabouts: {
      label: t("games.listToolbar.whereaboutsLabel"),
      applicable: onWhereaboutsChange !== undefined,
    },
    purchasedFrom: {
      label: t("games.listToolbar.purchasedFromLabel"),
      applicable: onPurchasedFromChange !== undefined,
    },
    location: {
      label: t("games.listToolbar.locationLabel"),
      applicable: onLocationsChange !== undefined,
    },
  };
  const filterFieldLabels: Record<FilterFieldKey, string> = {
    toggles: t("games.listToolbar.customize.togglesLabel"),
    gameType: t("games.listToolbar.gameTypeLabel"),
    tags: t("games.listToolbar.tagLabel"),
    genres: t("games.listToolbar.genreLabel"),
    gameModes: t("games.listToolbar.gameModeLabel"),
    localPlayers: t("games.listToolbar.localPlayersLabel"),
    onlineMultiplayer: t("games.listToolbar.onlineMultiplayerOnlyLabel"),
    coop: t("games.listToolbar.coopOnlyLabel"),
    timeToBeat: t("games.listToolbar.timeToBeatLabel"),
    rating: t("games.listToolbar.ratingLabel"),
    ownership: t("games.listToolbar.ownershipLabel"),
    playStatus: t("games.listToolbar.playStatusLabel"),
    platforms: t("games.listToolbar.consoleLabel"),
    release: t("games.listToolbar.releaseStatusLabel"),
    formats: t("games.listToolbar.formatLabel"),
    storefronts: t("games.listToolbar.storefrontLabel"),
    collections: t("games.listToolbar.collectionLabel"),
    franchises: t("games.listToolbar.seriesLabel"),
    steelbookOnly: t("games.listToolbar.steelbookOnlyLabel"),
    condition: t("games.listToolbar.conditionLabel"),
    whereabouts: t("games.listToolbar.whereaboutsLabel"),
    purchasedFrom: t("games.listToolbar.purchasedFromLabel"),
    location: t("games.listToolbar.locationLabel"),
  };

  // The fields the Customize dialog lists: the saved layout, restricted to what this
  // page renders. Fields other pages render keep their saved places — the save handler
  // merges them back (see below).
  const customizableFields = filterLayout.filter(
    (field) => filterFieldDefs[field.key].applicable
  );

  // Saving a layout that hides a field also clears that field's values — a hidden
  // field must not keep filtering silently (same rule as the storefront effect above).
  // Only newly hidden fields are cleared. MatchAll choices for several fields share one
  // map, so they're collected and applied in a single update.
  const handleSaveFilterLayout = async (draft: FilterField[]) => {
    const previouslyHidden = new Set(
      filterLayout.filter((field) => field.hidden).map((field) => field.key)
    );
    const matchAllFieldFor: Partial<Record<FilterFieldKey, MatchAllField>> = {
      tags: "tag",
      genres: "genre",
      gameModes: "gameMode",
      ownership: "ownership",
      playStatus: "playStatus",
      platforms: "platform",
      formats: "format",
      storefronts: "storefront",
      collections: "collection",
      franchises: "franchise",
      condition: "condition",
      whereabouts: "whereabouts",
      purchasedFrom: "purchasedFrom",
      location: "location",
    };
    const matchAllClears: Partial<Record<MatchAllField, boolean>> = {};
    const clearMatchAll = (key: FilterFieldKey) => {
      const matchAllField = matchAllFieldFor[key];
      if (matchAllField && matchAll[matchAllField]) matchAllClears[matchAllField] = false;
    };
    for (const field of draft) {
      if (!field.hidden || previouslyHidden.has(field.key)) continue;
      if (field.key === "toggles") {
        if (showMissing) onShowMissingChange?.(false);
        if (includeAddons) onIncludeAddonsChange?.(false);
      } else if (field.key === "gameType") {
        if (gameTypes.length > 0) onGameTypesChange([]);
        if (gameTypeExclude) onGameTypeExcludeChange(false);
      } else if (field.key === "tags") {
        if (tagIds.length > 0) onTagIdsChange([]);
        if (tagExclude) onTagExcludeChange(false);
      } else if (field.key === "genres") {
        if (genreIds.length > 0) onGenreIdsChange([]);
        if (genreExclude) onGenreExcludeChange(false);
      } else if (field.key === "gameModes") {
        if (gameModes.length > 0) onGameModesChange([]);
        if (gameModeExclude) onGameModeExcludeChange(false);
      } else if (field.key === "localPlayers") {
        if (localPlayersMin !== null) onLocalPlayersMinChange(null);
      } else if (field.key === "onlineMultiplayer") {
        if (onlineMultiplayerOnly) onOnlineMultiplayerOnlyChange(false);
      } else if (field.key === "coop") {
        if (coopOnly) onCoopOnlyChange(false);
      } else if (field.key === "timeToBeat") {
        if (timeToBeat !== null) onTimeToBeatChange(null);
      } else if (field.key === "rating") {
        if (ratingMin !== null) onRatingMinChange(null);
      } else if (field.key === "ownership") {
        if (ownershipStatuses.length > 0) onOwnershipStatusesChange([]);
        if (ownershipExclude) onOwnershipExcludeChange(false);
      } else if (field.key === "playStatus") {
        if (playStatuses.length > 0) onPlayStatusesChange([]);
        if (playStatusExclude) onPlayStatusExcludeChange(false);
      } else if (field.key === "platforms") {
        if (platformKeys.length > 0) onPlatformKeysChange([]);
        if (platformExclude) onPlatformExcludeChange(false);
      } else if (field.key === "release") {
        if (releaseStatuses.length > 0) onReleaseStatusesChange([]);
        if (releaseYearFrom !== null) onReleaseYearFromChange(null);
        if (releaseYearTo !== null) onReleaseYearToChange(null);
      } else if (field.key === "formats") {
        if (formats.length > 0) onFormatsChange([]);
        if (formatExclude) onFormatExcludeChange(false);
      } else if (field.key === "storefronts") {
        if (storefronts.length > 0) onStorefrontsChange([]);
        if (storefrontExclude) onStorefrontExcludeChange(false);
      } else if (field.key === "collections") {
        if (collectionIds.length > 0) onCollectionIdsChange([]);
        if (collectionExclude) onCollectionExcludeChange(false);
      } else if (field.key === "franchises") {
        if (franchiseIds.length > 0) onFranchiseIdsChange([]);
        if (franchiseExclude) onFranchiseExcludeChange(false);
      } else if (field.key === "steelbookOnly") {
        if (steelbookOnly) onSteelbookOnlyChange?.(false);
      } else if (field.key === "condition") {
        if (conditions.length > 0) onConditionsChange?.([]);
        if (conditionExclude) onConditionExcludeChange?.(false);
      } else if (field.key === "whereabouts") {
        if (whereabouts.length > 0) onWhereaboutsChange?.([]);
        if (whereaboutsExclude) onWhereaboutsExcludeChange?.(false);
      } else if (field.key === "purchasedFrom") {
        if (purchasedFrom.length > 0) onPurchasedFromChange?.([]);
        if (purchasedFromExclude) onPurchasedFromExcludeChange?.(false);
      } else if (field.key === "location") {
        if (locations.length > 0) onLocationsChange?.([]);
        if (locationExclude) onLocationExcludeChange?.(false);
      }
      clearMatchAll(field.key);
    }
    if (Object.keys(matchAllClears).length > 0) {
      onMatchAllChange({ ...matchAll, ...matchAllClears });
    }
    // Merge the draft back into the full saved layout: fields this page doesn't render
    // keep their saved places, and the listed fields take the draft's order.
    const draftKeys = new Set(draft.map((field) => field.key));
    let draftIndex = 0;
    const merged = filterLayout.map((field) =>
      draftKeys.has(field.key) ? draft[draftIndex++] : field
    );
    try {
      await saveFilterLayout.mutateAsync({ layout: merged });
      setCustomizeFiltersOpen(false);
    } catch (error) {
      console.error("Error saving the filter layout:", error);
      toast.error(t("games.listToolbar.customize.saveError"), TOAST_OPTIONS);
    }
  };

  const handleClearFilters = () => {
    onOwnershipStatusesChange([]);
    onOwnershipExcludeChange(false);
    onPlatformKeysChange([]);
    onPlatformExcludeChange(false);
    onTagIdsChange([]);
    onTagExcludeChange(false);
    onGenreIdsChange([]);
    onGenreExcludeChange(false);
    onReleaseStatusesChange([]);
    onReleaseYearFromChange(null);
    onReleaseYearToChange(null);
    onLocalPlayersMinChange(null);
    onOnlineMultiplayerOnlyChange(false);
    onCoopOnlyChange(false);
    onTimeToBeatChange(null);
    onRatingMinChange(null);
    onGameModesChange([]);
    onGameModeExcludeChange(false);
    onCollectionIdsChange([]);
    onCollectionExcludeChange(false);
    onFranchiseIdsChange([]);
    onFranchiseExcludeChange(false);
    onGameTypesChange([]);
    onGameTypeExcludeChange(false);
    onFormatsChange([]);
    onFormatExcludeChange(false);
    onStorefrontsChange([]);
    onStorefrontExcludeChange(false);
    onPlayStatusesChange([]);
    onPlayStatusExcludeChange(false);
    onMatchAllChange({});
    onSteelbookOnlyChange?.(false);
    onConditionsChange?.([]);
    onConditionExcludeChange?.(false);
    onWhereaboutsChange?.([]);
    onWhereaboutsExcludeChange?.(false);
    onPurchasedFromChange?.([]);
    onPurchasedFromExcludeChange?.(false);
    onLocationsChange?.([]);
    onLocationExcludeChange?.(false);
  };

  if (selectionMode) {
    return (
      <Paper sx={{ p: { xs: 1.5, sm: 2 }, borderRadius: 2 }}>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: "center" }}>
          <IconButton
            onClick={onExitSelectionMode}
            aria-label={t("games.listToolbar.exitSelectionModeAriaLabel")}
          >
            <CloseIcon />
          </IconButton>
          <Typography variant="subtitle1" sx={{ flexGrow: 1 }}>
            {t("games.listToolbar.selectedCount", { count: selectedCount })}
          </Typography>
          <Tooltip
            title={
              allVisibleSelected
                ? t("games.listToolbar.deselectAllTooltip")
                : t("games.listToolbar.selectAllTooltip")
            }
          >
            <IconButton
              onClick={onToggleSelectAll}
              aria-label={
                allVisibleSelected
                  ? t("games.listToolbar.deselectAllAriaLabel")
                  : t("games.listToolbar.selectAllAriaLabel")
              }
              aria-pressed={allVisibleSelected}
              disabled={visibleCount === 0}
              color={allVisibleSelected ? "primary" : "default"}
              sx={{ bgcolor: allVisibleSelected ? "action.selected" : undefined }}
            >
              <DoneAllIcon />
            </IconButton>
          </Tooltip>
          <ButtonGroup ref={buttonGroupRef} color="primary" variant="contained" disabled={selectedCount === 0}>
            <Button startIcon={<LabelIcon />} onClick={onManageTagsClick}>
              {t("games.listToolbar.manageTagsButton")}
            </Button>
            <Button
              size="small"
              onClick={() => setBulkActionsMenuOpen(true)}
              aria-label={t("games.listToolbar.moreBulkActionsAriaLabel")}
              aria-haspopup="menu"
              aria-expanded={bulkActionsMenuOpen}
            >
              <ArrowDropDownIcon />
            </Button>
          </ButtonGroup>
          <Menu
            anchorEl={buttonGroupRef.current}
            open={bulkActionsMenuOpen}
            onClose={() => setBulkActionsMenuOpen(false)}
            anchorOrigin={{ vertical: "bottom", horizontal: "left" }}
            transformOrigin={{ vertical: "top", horizontal: "left" }}
            slotProps={{
              list: { sx: { py: 0 } },
              paper: {
                sx: {
                  mt: 0.5,
                  width: buttonGroupRef.current?.offsetWidth,
                  borderTopLeftRadius: 0,
                  borderTopRightRadius: 0,
                },
              },
            }}
          >
            {onBulkUnhide ? (
              <MenuItem
                onClick={() => {
                  setBulkActionsMenuOpen(false);
                  onBulkUnhide();
                }}
                sx={{ minHeight: buttonGroupRef.current?.offsetHeight }}
              >
                <ListItemIcon>
                  <VisibilityIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>{t("games.listToolbar.unhideButton")}</ListItemText>
              </MenuItem>
            ) : null}
            {onBulkHide ? (
              <MenuItem
                onClick={() => {
                  setBulkActionsMenuOpen(false);
                  onBulkHide();
                }}
                sx={{ minHeight: buttonGroupRef.current?.offsetHeight }}
              >
                <ListItemIcon>
                  <VisibilityOffIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>{t("games.listToolbar.hideFromPublicButton")}</ListItemText>
              </MenuItem>
            ) : null}
            <MenuItem
              onClick={() => {
                setBulkActionsMenuOpen(false);
                setConfirmRemoveOpen(true);
              }}
              sx={{ minHeight: buttonGroupRef.current?.offsetHeight }}
            >
              <ListItemIcon>
                <DeleteIcon fontSize="small" />
              </ListItemIcon>
              <ListItemText>{t("common.remove")}</ListItemText>
            </MenuItem>
          </Menu>
          <ConfirmDialog
            open={confirmRemoveOpen}
            title={t("games.listToolbar.confirmRemoveTitle")}
            description={t("games.listToolbar.confirmRemoveMessage", { count: selectedCount })}
            confirmLabel={t("common.remove")}
            onClose={() => setConfirmRemoveOpen(false)}
            onConfirm={() => {
              setConfirmRemoveOpen(false);
              onBulkDelete?.();
            }}
          />
        </Stack>
      </Paper>
    );
  }

  return (
    <Stack spacing={1.5} sx={{ pt: 2 }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: "center" }}>
        {onEnterSelectionMode ? (
          <Tooltip title={t("games.listToolbar.selectGames")}>
            <IconButton
              onClick={onEnterSelectionMode}
              aria-label={t("games.listToolbar.selectGames")}
              disabled={visibleCount === 0}
              sx={{ alignSelf: "center" }}
            >
              <CheckBoxOutlineBlankIcon />
            </IconButton>
          </Tooltip>
        ) : null}
        <TextField
            label={t("games.listToolbar.searchLabel")}
            variant="outlined"
            size="small"
            value={searchKeyword}
            onChange={(event) => onSearchKeywordChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && onSearchSubmit) {
                event.preventDefault();
                onSearchSubmit();
              }
            }}
            placeholder={t("games.listToolbar.searchPlaceholder")}
            slotProps={{
              input: {
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon style={{ cursor: "pointer" }} />
                  </InputAdornment>
                ),
                endAdornment: searchKeyword && (
                  <InputAdornment position="end">
                    <IconButton
                      aria-label={t("common.clearSearch")}
                      onClick={() => onSearchKeywordChange("")}
                      edge="end"
                      size="small"
                    >
                      <ClearIcon />
                    </IconButton>
                  </InputAdornment>
                ),
              },
            }}
            fullWidth
          />
          {onCardSizeChange !== undefined && cardSize !== undefined ? (
            <Tooltip title={t("games.listToolbar.optionsButton")}>
              <IconButton
                onClick={(event) => setOptionsMenuAnchor(event.currentTarget)}
                aria-label={t("games.listToolbar.optionsButton")}
                aria-haspopup="menu"
                aria-expanded={optionsMenuAnchor !== null}
                sx={{ alignSelf: "center" }}
              >
                <TuneIcon />
              </IconButton>
            </Tooltip>
          ) : null}
          <Tooltip title={sortTooltip}>
            <IconButton
              onClick={(event) => setSortMenuAnchor(event.currentTarget)}
              aria-label={t("games.listToolbar.sortByLabel")}
              aria-haspopup="menu"
              aria-expanded={sortMenuAnchor !== null}
              sx={{ alignSelf: "center" }}
            >
              <SortIcon />
            </IconButton>
          </Tooltip>
          <Tooltip title={t("games.listToolbar.filtersButtonLabel")}>
            <IconButton
              onClick={() => setFiltersOpen(true)}
              aria-label={t("games.listToolbar.filtersButtonLabel")}
              sx={{ alignSelf: "center" }}
            >
              <Badge badgeContent={activeFilterCount} color="primary">
                <FilterAltIcon />
              </Badge>
            </IconButton>
          </Tooltip>
        </Stack>
        <Menu
          anchorEl={sortMenuAnchor}
          open={sortMenuAnchor !== null}
          onClose={() => setSortMenuAnchor(null)}
        >
          {GAME_SORT_FIELDS.map((option) => {
            const selected = option.field === gameSortField(sort);
            return (
              <MenuItem
                key={option.field}
                selected={selected}
                onClick={() => {
                  onSortChange(pickGameSortField(sort, option.field));
                  setSortMenuAnchor(null);
                }}
              >
                <ListItemText>{t(option.labelKey)}</ListItemText>
                {selected ? <CheckIcon fontSize="small" color="primary" sx={{ ml: 2 }} /> : null}
              </MenuItem>
            );
          })}
          <Divider />
          <MenuItem
            selected={sortDirection === "asc"}
            onClick={() => {
              onSortChange(makeGameSort(gameSortField(sort), "asc"));
              setSortMenuAnchor(null);
            }}
          >
            <ListItemText>{t("games.listView.sortAscending")}</ListItemText>
            {sortDirection === "asc" ? <CheckIcon fontSize="small" color="primary" sx={{ ml: 2 }} /> : null}
          </MenuItem>
          <MenuItem
            selected={sortDirection === "desc"}
            onClick={() => {
              onSortChange(makeGameSort(gameSortField(sort), "desc"));
              setSortMenuAnchor(null);
            }}
          >
            <ListItemText>{t("games.listView.sortDescending")}</ListItemText>
            {sortDirection === "desc" ? <CheckIcon fontSize="small" color="primary" sx={{ ml: 2 }} /> : null}
          </MenuItem>
        </Menu>
        <Menu
          anchorEl={optionsMenuAnchor}
          open={optionsMenuAnchor !== null}
          onClose={() => setOptionsMenuAnchor(null)}
        >
          <Box sx={{ px: 2, py: 1.5, width: 240 }}>
            <Typography variant="subtitle2" gutterBottom>
              {t("settings.appearance.cardSize")}
            </Typography>
            <Box sx={{ px: 1 }}>
              <Slider
                value={cardSize ?? 1.0}
                onChange={(_event, value) => onCardSizeChange?.(value as number)}
                // Card size only sizes the Covers grid — the row views ignore it.
                disabled={view !== undefined && view !== "covers"}
                min={0.5}
                max={2.0}
                step={0.1}
                marks={[
                  { value: 0.5, label: t("settings.appearance.cardSizeSmall") },
                  { value: 1.0, label: t("settings.appearance.cardSizeMedium") },
                  { value: 2.0, label: t("settings.appearance.cardSizeLarge") },
                ]}
                valueLabelDisplay="auto"
                valueLabelFormat={(value) => `${Math.round(value * 100)}%`}
                aria-label={t("settings.appearance.cardSize")}
              />
            </Box>
            <Typography variant="caption" color="text.secondary">
              {t("games.listToolbar.cardSizePageNote")}
            </Typography>
            {onShowHiddenChange !== undefined ? (
              <>
                <Divider sx={{ my: 1.5 }} />
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={showHidden ?? false}
                      onChange={(event) => onShowHiddenChange(event.target.checked)}
                    />
                  }
                  label={t("games.listToolbar.showHidden")}
                />
              </>
            ) : null}
            {onViewChange !== undefined && view !== undefined ? (
              <>
                <Divider sx={{ my: 1.5 }} />
                <Typography variant="subtitle2" gutterBottom>
                  {t("games.listView.view")}
                </Typography>
                {VIEW_OPTIONS.map((option) => {
                  const selected = view === option.value;
                  return (
                    <MenuItem
                      key={option.value}
                      selected={selected}
                      onClick={() => {
                        onViewChange(option.value);
                        setOptionsMenuAnchor(null);
                      }}
                      sx={{ px: 0 }}
                    >
                      <ListItemIcon sx={{ minWidth: 32 }}>{option.icon}</ListItemIcon>
                      <ListItemText>{t(option.labelKey)}</ListItemText>
                      {selected ? <CheckIcon fontSize="small" color="primary" sx={{ ml: 2 }} /> : null}
                    </MenuItem>
                  );
                })}
              </>
            ) : null}
          </Box>
        </Menu>
        <Dialog open={filtersOpen} onClose={() => setFiltersOpen(false)} fullWidth maxWidth="md">
          <DialogTitle sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            {t("games.listToolbar.filtersButtonLabel")}
            <Box sx={{ flexGrow: 1 }} />
            <Tooltip title={t("games.listToolbar.customize.button")}>
              <IconButton
                onClick={() => setCustomizeFiltersOpen(true)}
                aria-label={t("games.listToolbar.customize.button")}
                edge="end"
              >
                <TuneIcon />
              </IconButton>
            </Tooltip>
          </DialogTitle>
          <DialogContent sx={{ pt: 3 }}>
              <Grid container spacing={2} sx={{ mt: 0.5, pt: 0.5 }}>
                {filterLayout.map((field) => {
                  if (field.hidden || !filterFieldDefs[field.key].applicable) return null;
                  return <Fragment key={field.key}>{filterFieldNodes[field.key]}</Fragment>;
                })}
              </Grid>
          </DialogContent>
          <DialogActions>
            <Button onClick={handleClearFilters} disabled={!hasActiveFilters}>
              {t("games.listToolbar.clearFiltersButton")}
            </Button>
            <Button onClick={() => setFiltersOpen(false)} variant="contained">
              {t("common.close")}
            </Button>
          </DialogActions>
        </Dialog>
        {customizeFiltersOpen ? (
          <CustomizeFiltersDialog
            fields={customizableFields}
            labels={filterFieldLabels}
            saving={saveFilterLayout.isPending}
            onClose={() => setCustomizeFiltersOpen(false)}
            onSave={(next) => void handleSaveFilterLayout(next)}
          />
        ) : null}
    </Stack>
  );
};

export default GameListToolbar;
