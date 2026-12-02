import { useMemo, type KeyboardEvent, type ReactNode } from "react";
import CheckIcon from "@mui/icons-material/Check";
import FavoriteIcon from "@mui/icons-material/Favorite";
import Box from "@mui/material/Box";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableContainer from "@mui/material/TableContainer";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TableSortLabel from "@mui/material/TableSortLabel";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import { resolveAssetUrl } from "../api/client";
import type { GameSortOption, GameSummary, PlayStatus, PlayStatusColor } from "../api/types";
import { gameSortDirection, gameSortField, nextGameSort, type GameSortField } from "../utils/gameSortOptions";
import { getAddonType, getReleaseYear } from "../utils/utils";
import { GAME_TYPE_OPTIONS } from "./GameListToolbar";

// The Games page's list views: Covers is the fork's existing cover grid (VirtualGameGrid
// + GameCard, rendered by GameList.tsx itself); the rest render here.
export type GameListView = "covers" | "table" | "overview" | "compact" | "timeline";

const PLAY_STATUS_COLORS: Record<PlayStatus, PlayStatusColor> = {
  none: "default",
  not_started: "default",
  backlog: "default",
  playing: "info",
  on_hold: "warning",
  endless: "secondary",
  completed: "success",
  abandoned: "error",
};

const PLAY_STATUS_LABEL_KEYS: Record<Exclude<PlayStatus, "none">, string> = {
  not_started: "games.card.playStatusNotStarted",
  backlog: "games.card.playStatusBacklog",
  playing: "games.card.playStatusPlaying",
  on_hold: "games.card.playStatusOnHold",
  endless: "games.card.playStatusEndless",
  completed: "games.card.playStatusCompleted",
  abandoned: "games.card.playStatusAbandoned",
};

// "Main Game", "Remaster", "DLC"… — the filter's game-type labels, then the add-on labels.
export function categoryLabel(game: Pick<GameSummary, "category">): string {
  return (
    GAME_TYPE_OPTIONS.find((option) => option.value === game.category)?.label ?? getAddonType(game) ?? ""
  );
}

interface RowsProps {
  games: GameSummary[];
  onOpen: (game: GameSummary) => void;
  selecting: boolean;
  selectedIds: ReadonlySet<number>;
  onToggleSelect: (gameId: number) => void;
}

interface TimelineProps extends RowsProps {
  // The list's sort: Date Added groups by the year the game was effectively
  // added, every other sort groups by the release year, and the year order
  // follows the sort direction.
  sort: GameSortOption;
}

// A row opens its game (or toggles it while selecting) on click, Enter or Space, like a card.
function rowHandlers(game: GameSummary, { onOpen, selecting, onToggleSelect }: RowsProps) {
  const activate = () => (selecting ? onToggleSelect(game.id) : onOpen(game));
  return {
    onClick: activate,
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        activate();
      }
    },
    tabIndex: 0,
  };
}

const Cover = ({ game, width }: { game: GameSummary; width: number }) => (
  <Box
    sx={{
      width,
      aspectRatio: "3 / 4",
      borderRadius: 1,
      overflow: "hidden",
      bgcolor: "action.hover",
      flexShrink: 0,
    }}
  >
    {game.coverUrl ? (
      <Box
        component="img"
        src={resolveAssetUrl(game.coverUrl) ?? undefined}
        alt=""
        loading="lazy"
        sx={{
          width: "100%",
          height: "100%",
          objectFit: "cover",
          display: "block",
          filter: !game.owned && !game.wishlisted ? "grayscale(1)" : "none",
        }}
      />
    ) : null}
  </Box>
);

// Inline owned/wishlisted marks for the row views (unlike OwnershipBadges, which is a
// floating overlay for cover art). Same colors as OwnershipBadges: green owned, pink wishlist.
const OwnershipIcons = ({ game }: { game: GameSummary }) => {
  const { t } = useTranslation();
  return (
    <Box component="span" sx={{ display: "inline-flex", gap: 0.5, verticalAlign: "middle" }}>
      {game.owned ? (
        <CheckIcon aria-label={t("ownershipBadges.ownedTooltip")} sx={{ fontSize: 17, color: "#6ee7a8" }} />
      ) : null}
      {game.wishlisted ? (
        <FavoriteIcon aria-label={t("ownershipBadges.wishlistTooltip")} sx={{ fontSize: 16, color: "#ff6b8b" }} />
      ) : null}
    </Box>
  );
};

// The card's chips (On sale, Missing, Custom) as small inline chips.
const StateChips = ({ game }: { game: GameSummary }) => {
  const { t } = useTranslation();
  const missing = game.autoDiscovered && !game.owned && !game.wishlisted;
  return (
    <>
      {game.isOnSale ? <Chip size="small" color="success" label={t("games.card.onSaleLabel")} /> : null}
      {missing ? <Chip size="small" color="primary" label={t("games.card.missingLabel")} /> : null}
      {game.igdbId === null && !missing ? <Chip size="small" label={t("games.card.customLabel")} /> : null}
    </>
  );
};

const PlayStatusChip = ({ status }: { status: PlayStatus | null }) => {
  const { t } = useTranslation();
  if (!status || status === "none") return null;
  return (
    <Chip
      size="small"
      color={PLAY_STATUS_COLORS[status]}
      label={t(PLAY_STATUS_LABEL_KEYS[status])}
    />
  );
};

const SelectBox = ({ game, selectedIds, onToggleSelect }: Pick<RowsProps, "selectedIds" | "onToggleSelect"> & { game: GameSummary }) => {
  const { t } = useTranslation();
  const selected = selectedIds.has(game.id);
  return (
    <Checkbox
      size="small"
      checked={selected}
      onClick={(event) => {
        event.stopPropagation();
        onToggleSelect(game.id);
      }}
      slotProps={{
        input: {
          "aria-label": selected
            ? t("games.card.deselectAriaLabel", { name: game.name })
            : t("games.card.selectAriaLabel", { name: game.name }),
        },
      }}
    />
  );
};

// A sortable Table column header: clicking it picks the field (its default direction),
// clicking again flips the direction — the same setting as the Sort menu.
const SortHeaderCell = ({
  field,
  sort,
  onSort,
  sx,
  children,
}: {
  field: GameSortField;
  sort: GameSortOption;
  onSort: (sort: GameSortOption) => void;
  sx?: object;
  children: ReactNode;
}) => {
  const active = gameSortField(sort) === field;
  return (
    <TableCell sortDirection={active ? gameSortDirection(sort) : false} sx={sx}>
      <TableSortLabel
        active={active}
        direction={active ? gameSortDirection(sort) : "asc"}
        onClick={() => onSort(nextGameSort(sort, field))}
      >
        {children}
      </TableSortLabel>
    </TableCell>
  );
};

interface GameTableProps extends RowsProps {
  // The list's sort, which a column header click changes (same setting as the Sort menu).
  sort: GameSortOption;
  onSortChange: (sort: GameSortOption) => void;
}

// Table view: one dense row per game, every field in its own column. Every column but the
// cover sorts the list when its header is clicked; clicking it again flips the direction.
export function GameTable(props: GameTableProps) {
  const { games, selecting, selectedIds, onToggleSelect, sort, onSortChange } = props;
  const { t } = useTranslation();
  const header = (field: GameSortField, label: ReactNode, sx?: object) => (
    <SortHeaderCell field={field} sort={sort} onSort={onSortChange} sx={sx}>
      {label}
    </SortHeaderCell>
  );
  return (
    <TableContainer
      sx={{
        border: 1,
        borderColor: "divider",
        borderRadius: 2,
        bgcolor: "background.paper",
        "& th, & td": { whiteSpace: "nowrap" },
      }}
    >
      <Table size="small" aria-label={t("nav.games")}>
        <TableHead>
          <TableRow>
            {selecting ? <TableCell padding="checkbox" /> : null}
            <TableCell sx={{ width: 46 }} />
            {header("name", t("games.listView.columnName"))}
            {header("library", t("games.listView.columnLibrary"))}
            {header("type", t("games.listView.columnType"), { display: { xs: "none", md: "table-cell" } })}
            {header("release_date", t("games.listView.columnYear"))}
            {header("platforms", t("games.listView.columnPlatforms"), { display: { xs: "none", sm: "table-cell" } })}
            {header("play_status", t("games.listToolbar.playStatusLabel"), { display: { xs: "none", md: "table-cell" } })}
            {header("rating", t("games.listView.columnRating"), { display: { xs: "none", lg: "table-cell" } })}
            {header("labels", t("games.listView.columnLabels"), { display: { xs: "none", md: "table-cell" } })}
          </TableRow>
        </TableHead>
        <TableBody>
          {games.map((game) => {
            const selected = selectedIds.has(game.id);
            return (
              <TableRow
                key={game.id}
                hover
                selected={selected}
                aria-label={game.name}
                {...rowHandlers(game, props)}
                sx={{ cursor: "pointer", "&:focus-visible": { outline: "2px solid", outlineColor: "primary.main", outlineOffset: -2 } }}
              >
                {selecting ? (
                  <TableCell padding="checkbox">
                    <SelectBox game={game} selectedIds={selectedIds} onToggleSelect={onToggleSelect} />
                  </TableCell>
                ) : null}
                <TableCell sx={{ py: 0.5 }}>
                  <Cover game={game} width={30} />
                </TableCell>
                <TableCell sx={{ fontWeight: 600, maxWidth: 360 }}>
                  <Box sx={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {game.name}
                  </Box>
                </TableCell>
                <TableCell>
                  <OwnershipIcons game={game} />
                </TableCell>
                <TableCell sx={{ display: { xs: "none", md: "table-cell" }, color: "text.secondary" }}>{categoryLabel(game)}</TableCell>
                <TableCell sx={{ color: "text.secondary" }}>{getReleaseYear(game.firstReleaseDate) ?? "—"}</TableCell>
                <TableCell sx={{ display: { xs: "none", sm: "table-cell" } }}>
                  {game.ownedPlatforms.length ? game.ownedPlatforms.join(", ") : "—"}
                </TableCell>
                <TableCell sx={{ display: { xs: "none", md: "table-cell" } }}>
                  <PlayStatusChip status={game.playStatus} />
                </TableCell>
                <TableCell sx={{ display: { xs: "none", lg: "table-cell" }, color: "text.secondary" }}>
                  {game.rating != null ? t("progress.ratingValue", { rating: game.rating }) : "—"}
                </TableCell>
                <TableCell sx={{ display: { xs: "none", md: "table-cell" }, whiteSpace: "nowrap", "& .MuiChip-root + .MuiChip-root": { ml: 0.5 } }}>
                  <StateChips game={game} />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

// Overview view: a bigger cover with the game's key facts beside it.
export function GameOverviewRows(props: RowsProps) {
  const { games, selecting, selectedIds, onToggleSelect } = props;
  const { t } = useTranslation();
  return (
    <Box sx={{ display: "flex", flexDirection: "column", gap: 1 }}>
      {games.map((game) => {
        const selected = selectedIds.has(game.id);
        const facts = [getReleaseYear(game.firstReleaseDate), categoryLabel(game), game.ownedPlatforms.join(", ")]
          .filter(Boolean)
          .join(" · ");
        return (
          <Box
            key={game.id}
            role="button"
            aria-label={game.name}
            aria-pressed={selecting ? selected : undefined}
            {...rowHandlers(game, props)}
            sx={{
              display: "flex",
              gap: 1.75,
              alignItems: "flex-start",
              p: 1,
              borderRadius: 2,
              border: 1,
              borderColor: selected ? "primary.main" : "divider",
              bgcolor: "background.paper",
              cursor: "pointer",
              "&:hover": { borderColor: "primary.main" },
              "&:focus-visible": { outline: "2px solid", outlineColor: "primary.main", outlineOffset: 2 },
            }}
          >
            {selecting ? <SelectBox game={game} selectedIds={selectedIds} onToggleSelect={onToggleSelect} /> : null}
            <Cover game={game} width={64} />
            <Box sx={{ minWidth: 0, flexGrow: 1, pt: 0.25 }}>
              <Box sx={{ display: "flex", alignItems: "center", gap: 1, fontWeight: 600, fontSize: 15 }}>
                <Box component="span" sx={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {game.name}
                </Box>
                <OwnershipIcons game={game} />
              </Box>
              <Box sx={{ color: "text.secondary", fontSize: 12.5, mt: 0.25 }}>{facts}</Box>
              <Box sx={{ display: "flex", gap: 0.75, flexWrap: "wrap", mt: 1 }}>
                <PlayStatusChip status={game.playStatus} />
                <StateChips game={game} />
                {game.rating != null ? <Chip size="small" variant="outlined" label={t("progress.ratingValue", { rating: game.rating })} /> : null}
              </Box>
            </Box>
          </Box>
        );
      })}
    </Box>
  );
}

// One slim row per game: name, platforms, year, play status. No cover art — the fastest
// way to scan the whole list.
function CompactRow({ game, ...props }: RowsProps & { game: GameSummary }) {
  const selected = props.selectedIds.has(game.id);
  const year = getReleaseYear(game.firstReleaseDate);
  return (
    <Box
      role="button"
      aria-label={game.name}
      aria-pressed={props.selecting ? selected : undefined}
      {...rowHandlers(game, props)}
      sx={{
        display: "flex",
        alignItems: "center",
        gap: 1.5,
        px: 1,
        py: 0.75,
        borderBottom: 1,
        borderColor: "divider",
        cursor: "pointer",
        bgcolor: selected ? "action.selected" : "transparent",
        "&:hover": { bgcolor: "action.hover" },
        "&:focus-visible": { outline: "2px solid", outlineColor: "primary.main", outlineOffset: -2 },
      }}
    >
      {props.selecting ? (
        <SelectBox game={game} selectedIds={props.selectedIds} onToggleSelect={props.onToggleSelect} />
      ) : null}
      <Box
        component="span"
        sx={{ minWidth: 0, flexGrow: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: 600 }}
      >
        {game.name}
      </Box>
      <Box
        component="span"
        sx={{ display: { xs: "none", sm: "block" }, color: "text.secondary", fontSize: 13, whiteSpace: "nowrap" }}
      >
        {game.ownedPlatforms.length ? game.ownedPlatforms.join(", ") : "—"}
      </Box>
      <Box component="span" sx={{ color: "text.secondary", fontSize: 13, whiteSpace: "nowrap" }}>
        {year ?? "—"}
      </Box>
      <PlayStatusChip status={game.playStatus} />
    </Box>
  );
}

// Compact view: the slim rows, one after another.
export function GameCompactRows(props: RowsProps) {
  return (
    <Box sx={{ display: "flex", flexDirection: "column" }}>
      {props.games.map((game) => (
        <CompactRow key={game.id} game={game} {...props} />
      ))}
    </Box>
  );
}

// Timeline view: the same slim rows, grouped under year headers. Which date the
// year comes from follows the active sort: Date Added groups by the year the
// game was effectively added, every other sort groups by the release year.
// The year order follows the sort direction (ascending = oldest first); games
// with no date for the active grouping go under "Unknown", always last.
// Within a year the list keeps its current sort order (the grouping preserves
// the incoming order).
export function GameTimelineRows(props: TimelineProps) {
  const { t } = useTranslation();
  const { sort } = props;
  const groups = useMemo(() => {
    const byDateAdded = gameSortField(sort) === "date_added";
    const byYear = new Map<number | null, GameSummary[]>();
    props.games.forEach((game) => {
      const year = getReleaseYear(byDateAdded ? game.dateAdded : game.firstReleaseDate);
      const list = byYear.get(year) ?? [];
      list.push(game);
      byYear.set(year, list);
    });
    const direction = gameSortDirection(sort);
    const years = [...byYear.keys()].sort((a, b) => {
      if (a === null) return 1;
      if (b === null) return -1;
      return direction === "desc" ? b - a : a - b;
    });
    return years.map((year) => ({ year, games: byYear.get(year) ?? [] }));
  }, [props.games, sort]);

  return (
    <Box sx={{ display: "flex", flexDirection: "column" }}>
      {groups.map(({ year, games }, index) => (
        <Box key={year ?? "unknown"}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700, mt: index === 0 ? 0 : 2, mb: 0.5 }}>
            {year ?? t("games.listView.timelineUnknownYear")}
          </Typography>
          {games.map((game) => (
            <CompactRow key={game.id} game={game} {...props} />
          ))}
        </Box>
      ))}
    </Box>
  );
}
