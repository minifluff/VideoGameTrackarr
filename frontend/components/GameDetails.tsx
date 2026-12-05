import { useEffect } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import Card from "@mui/material/Card";
import Grid from "@mui/material/Grid";
import Skeleton from "@mui/material/Skeleton";
import Stack from "@mui/material/Stack";
import { useTranslation } from "react-i18next";
import type { GameSummary } from "../api/types";
import { useAddons, useGame } from "../hooks/useGames";
import { useLibraryItems } from "../hooks/useLibrary";
import { useCreateNote, useDeleteNote, useNotes, useUpdateNote } from "../hooks/useNotes";
import { usePlatforms } from "../hooks/usePlatforms";
import { useRegions } from "../hooks/useRegions";
import { useAttachTag, useDetachTag } from "../hooks/useTags";
import { useToysToLifeGameSection, useToysToLifeWorksWith } from "../hooks/useToysToLife";
import { useAppearance } from "../theme/AppearanceProvider";
import { gameIdentifier } from "../utils/identifiers";
import GameAboutSection from "./GameAboutSection";
import GameActionButtons from "./GameActionButtons";
import GameAddonsSection from "./GameAddonsSection";
import GameCoverCard from "./GameCoverCard";
import GameLibrarySection from "./GameLibrarySection";
import GameOwnedOnSection from "./GameOwnedOnSection";
import GameProgressSection from "./GameProgressSection";
import GuidesCheatsSection from "./GuidesCheatsSection";
import NotesSection from "./NotesSection";
import NotFoundPage from "./NotFoundPage";
import PlayersSection from "./PlayersSection";
import TagsSection from "./TagsSection";
import ToysToLifeSection from "./ToysToLifeSection";
import ToysToLifeWorksWithSection from "./ToysToLifeWorksWithSection";

// Total fixed chrome stacked above the scrollable content: AppShell.tsx's AppBar (56px
// compact / 64px at sm+) plus Breadcrumbs.tsx's separately-fixed bar (its own 40px,
// positioned at top: appBarHeight) — 96/104px — plus an 8px buffer so a scrolled-to
// section's header isn't flush against the breadcrumb bar.
const SECTION_SCROLL_MARGIN_TOP = { xs: 104, sm: 112 };

const sectionCardSx = {
  borderRadius: 2,
  overflow: "hidden",
  scrollMarginTop: SECTION_SCROLL_MARGIN_TOP,
} as const;

const GameDetails = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { identifier } = useParams<{ identifier: string }>();

  const { data: game, isError } = useGame(identifier);
  const gameId = game?.id ?? NaN;
  const { data: addons } = useAddons(gameId);
  const { data: toysToLife } = useToysToLifeGameSection(gameId);
  const { data: toysToLifeWorksWith } = useToysToLifeWorksWith(gameId);
  const { data: libraryItems } = useLibraryItems(gameId);
  const { data: platforms } = usePlatforms();
  const { data: regions } = useRegions();
  const attachTag = useAttachTag(gameId);
  const detachTag = useDetachTag(gameId);
  const { data: notes } = useNotes(gameId);
  const createNote = useCreateNote(gameId);
  const updateNote = useUpdateNote(gameId);
  const deleteNote = useDeleteNote(gameId);
  // A hidden section renders nothing — no placeholder, no empty card. The
  // flags come from the same appearance settings the Settings → Game Details
  // toggles save, so the page follows a toggle without a reload.
  const {
    hideGameDetailsAbout,
    hideGameDetailsTags,
    hideGameDetailsLibrary,
    hideGameDetailsPlayers,
    hideGameDetailsAddons,
    hideGameDetailsProgress,
    hideGameDetailsGuides,
    hideGameDetailsNotes,
  } = useAppearance();

  // Replaces the old tab-based deep links (e.g. jumping straight to the Actions tab) —
  // deferred to the next paint via requestAnimationFrame so the layout above the target
  // section (which depends on `game` having loaded) has settled first.
  useEffect(() => {
    if (!location.hash || !game) return;
    const id = location.hash.slice(1);
    requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }, [location.hash, game]);

  if (isError) {
    return (
      <NotFoundPage
        title={t("errors.gameNotFoundTitle")}
        message={t("errors.notFoundMessage")}
        actionLabel={t("errors.backTo", { page: t("nav.games") })}
        actionTo="/games"
      />
    );
  }

  if (!game) {
    return (
      <Grid container spacing={{ xs: 2, md: 3 }} sx={{ alignItems: "flex-start" }}>
        <Grid size={{ xs: 12, md: 3 }}>
          <Stack spacing={2}>
            <Skeleton variant="rectangular" sx={{ borderRadius: 2, aspectRatio: "3 / 4" }} />
            <Skeleton variant="text" width="60%" />
            <Skeleton variant="rectangular" height={36} sx={{ borderRadius: 1 }} />
          </Stack>
        </Grid>
        <Grid size={{ xs: 12, md: 9 }}>
          <Stack spacing={3}>
            <Skeleton variant="text" width="40%" height={40} />
            <Skeleton variant="rectangular" height={120} sx={{ borderRadius: 2 }} />
            <Skeleton variant="rectangular" height={200} sx={{ borderRadius: 2 }} />
          </Stack>
        </Grid>
      </Grid>
    );
  }

  // Whether removal/the Addons section make sense here is about the *relationship* (does
  // this game have a parent?), not the category label — a manually-added game can be
  // categorized as a DLC/addon (cosmetic) while still being a standalone, top-level record
  // with no parent to cascade-delete it, so it still needs its own Remove Game action.
  const hasParentGame = game.parentGameId !== null;
  // Resyncing a game also re-fetches all of its addons from IGDB, so an addon resyncs via
  // its parent's id rather than its own — see GameActionButtons' resyncGameId prop.
  const resyncGameId = hasParentGame ? (game.parentGameId as number) : gameId;
  // Only exists locally because a Collection/Series "what's missing" resync discovered it —
  // see GameActionButtons.tsx and api/types.ts's GameDetail.autoDiscovered for what this
  // gates: no Resync/Remove (nothing to resync/remove from a library that was never asked
  // for) and no Tags/Your Library/Progress/Notes (nothing to tag, own, or track yet).
  const isAutoDiscovered = game.autoDiscovered;

  const handleAddonClick = (addon: GameSummary) => {
    navigate(`/addon/${gameIdentifier(addon)}`);
  };

  return (
    <Grid container spacing={{ xs: 2, md: 3 }} sx={{ alignItems: "flex-start" }}>
      <Grid size={{ xs: 12, md: 3 }}>
        <Stack spacing={2}>
          <GameCoverCard game={game} />
          <GameOwnedOnSection createdAt={game.createdAt} libraryItems={libraryItems} />
          <GameActionButtons
            gameId={gameId}
            gameIdentifier={identifier!}
            gameName={game.name}
            gameCategory={game.category}
            hasParentGame={hasParentGame}
            hasIgdbId={game.igdbId !== null}
            resyncGameId={resyncGameId}
            isAutoDiscovered={isAutoDiscovered}
            libraryItems={libraryItems}
            onGameRemoved={() => navigate("/games")}
          />
        </Stack>
      </Grid>
      <Grid size={{ xs: 12, md: 9 }}>
        <Stack spacing={3}>
          {!hideGameDetailsAbout ? (
            <Card id="about" sx={sectionCardSx}>
              <GameAboutSection game={game} />
            </Card>
          ) : null}
          {!hideGameDetailsTags && !isAutoDiscovered ? (
            <Card id="tags" sx={sectionCardSx}>
              <TagsSection
                tags={game.tags}
                onAttach={(tagId) => attachTag.mutateAsync(tagId)}
                onDetach={(tagId) => detachTag.mutateAsync(tagId)}
              />
            </Card>
          ) : null}
          {!hideGameDetailsLibrary && !isAutoDiscovered ? (
            <Card id="library" sx={sectionCardSx}>
              <GameLibrarySection
                gameId={gameId}
                gameName={game.name}
                libraryItems={libraryItems}
                platforms={platforms}
                regions={regions}
                gameCategory={game.category}
                hideFromPublic={game.hideFromPublic}
              />
            </Card>
          ) : null}
          {!hideGameDetailsPlayers && !isAutoDiscovered ? (
            <Card id="players" sx={sectionCardSx}>
              <PlayersSection {...game} />
            </Card>
          ) : null}
          {!hideGameDetailsAddons && !hasParentGame ? (
            <Card id="addons" sx={sectionCardSx}>
              <GameAddonsSection addons={addons} onAddonClick={handleAddonClick} />
            </Card>
          ) : null}
          {!hasParentGame && toysToLife ? (
            <Card id="toys-to-life" sx={sectionCardSx}>
              <ToysToLifeSection section={toysToLife} />
            </Card>
          ) : null}
          {(toysToLifeWorksWith ?? []).map((section) => (
            <Card key={section.line} id={`toys-to-life-${section.line}`} sx={sectionCardSx}>
              <ToysToLifeWorksWithSection section={section} />
            </Card>
          ))}
          {!hideGameDetailsProgress && !hasParentGame && !isAutoDiscovered ? (
            <Card id="progress" sx={sectionCardSx}>
              <GameProgressSection
                gameId={gameId}
                libraryItems={libraryItems}
                platforms={platforms}
                playStatus={game.playStatus}
              />
            </Card>
          ) : null}
          {!hideGameDetailsGuides && !isAutoDiscovered ? (
            <Card id="guides" sx={sectionCardSx}>
              <GuidesCheatsSection gameId={gameId} libraryItems={libraryItems} gamePlatforms={game.platforms} />
            </Card>
          ) : null}
          {!hideGameDetailsNotes && !isAutoDiscovered ? (
            <Card id="notes" sx={sectionCardSx}>
              <NotesSection
                notes={notes}
                isCreating={createNote.isPending}
                onCreate={(body) => createNote.mutateAsync(body)}
                onUpdate={(noteId, body) => updateNote.mutateAsync({ noteId, body })}
                onDelete={(noteId) => deleteNote.mutateAsync(noteId)}
              />
            </Card>
          ) : null}
        </Stack>
      </Grid>
    </Grid>
  );
};

export default GameDetails;
