import { useState } from "react";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import CheckIcon from "@mui/icons-material/Check";
import FavoriteIcon from "@mui/icons-material/Favorite";
import MenuBookIcon from "@mui/icons-material/MenuBook";
import OpenInNewIcon from "@mui/icons-material/OpenInNew";
import ToysIcon from "@mui/icons-material/ToysOutlined";
import VideogameAssetIcon from "@mui/icons-material/VideogameAssetOutlined";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import { useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { resolveAssetUrl } from "../api/client";
import type { ToysToLifeReleaseDate, ToysToLifeReleaseRegion } from "../api/types";
import {
  useAttachToyTag,
  useCreateToysToLifeNote,
  useDeleteToysToLifeNote,
  useDetachToyTag,
  useSetToysToLifeRating,
  useToysToLifeItem,
  useToysToLifeNotes,
  useUpdateToysToLifeNote,
} from "../hooks/useToysToLife";
import {
  contentsLabel,
  modelNumberLabel,
  packTypeLabel,
  parentGamePath,
  setNumberFromIdentifier,
} from "../utils/toysToLife";
import { DetailColumns, EmptyLine, Facts, Pill } from "./Detail";
import { Section } from "./Section";
import ExpandableText from "./ExpandableText";
import NotesSection from "./NotesSection";
import NotFoundPage from "./NotFoundPage";
import { RatingSection } from "./RatingSection";
import TagsSection from "./TagsSection";
import ToysToLifeCollectionSection from "./ToysToLifeCollectionSection";
import ToysToLifeWorksWith from "./ToysToLifeWorksWith";

const REGION_KEYS: Record<ToysToLifeReleaseRegion, string> = {
  north_america: "games.about.regionNorthAmerica",
  europe: "games.about.regionEurope",
  japan: "games.about.regionJapan",
  australia: "games.about.regionAustralia",
  worldwide: "games.about.regionWorldwide",
};

// "2015-09-27" in the reader's language; a bare year ("2017") as is. Built from its parts, so
// it's that day wherever you are (new Date("2015-09-27") is midnight UTC).
function formatToyDate(date: string, language: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return date;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3])).toLocaleDateString(language, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

const earliestYear = (dates: ToysToLifeReleaseDate[]) =>
  dates.length ? dates.map((releaseDate) => releaseDate.date).sort()[0].slice(0, 4) : null;

// A Toys-to-Life pack's page: the pack's art and ownership up top, About and Release Dates
// (and an amiibo's Works with, in place of the game it's for), then your rating, your copies
// (Your Collection), tags and notes. Adapted from upstream's page to this fork's detail-page
// kit (no Page/HardwareHero/DocumentsSection here — the manual is a hero link instead).
const ToysToLifePackDetails = () => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { line, pack } = useParams<{ line: string; pack: string }>();
  const { data: item, isError } = useToysToLifeItem(line, setNumberFromIdentifier(pack));
  const itemId = item?.id ?? NaN;

  const setRating = useSetToysToLifeRating(itemId);
  const attachTag = useAttachToyTag(itemId);
  const detachTag = useDetachToyTag(itemId);
  const { data: notes } = useToysToLifeNotes(itemId);
  const createNote = useCreateToysToLifeNote(itemId);
  const updateNote = useUpdateToysToLifeNote(itemId);
  const deleteNote = useDeleteToysToLifeNote(itemId);
  const [imageFailed, setImageFailed] = useState(false);

  if (isError) {
    return (
      <NotFoundPage
        title={t("errors.toyNotFoundTitle")}
        message={t("errors.notFoundMessage")}
        actionLabel={t("errors.backTo", { page: t("nav.toysToLife") })}
        actionTo={`/toys-to-life/${line ?? ""}`}
      />
    );
  }

  if (!item) {
    return (
      <Paper sx={{ p: 3, textAlign: "center" }}>{t("common.loading")}</Paper>
    );
  }

  // Both chips when you own one copy and want another, as on a game's page.
  const { owned, wishlisted } = item;
  const subline = [item.setNumber, packTypeLabel(item.packType, t), item.series ?? item.element ?? item.franchise, earliestYear(item.releaseDates)]
    .filter(Boolean)
    .join(" · ");

  return (
    <Box>
      <Button
        startIcon={<ArrowBackIcon />}
        onClick={() => navigate(`/toys-to-life/${line ?? ""}`)}
        sx={{ mb: 2, textTransform: "none" }}
      >
        {item.lineName}
      </Button>
      <Paper sx={{ p: { xs: 2, md: 3 }, mb: 1 }}>
        <Box sx={{ display: "flex", gap: { xs: 2, md: 3 }, flexWrap: "wrap" }}>
          {item.imageUrl && !imageFailed ? (
            <Box
              component="img"
              src={resolveAssetUrl(item.imageUrl) ?? undefined}
              alt={item.name}
              onError={() => setImageFailed(true)}
              sx={{ width: { xs: 120, md: 180 }, height: { xs: 120, md: 180 }, objectFit: "contain" }}
            />
          ) : null}
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography variant="h4" component="h1" sx={{ fontWeight: 700 }}>
              {item.name}
            </Typography>
            {subline ? (
              <Typography color="text.secondary" sx={{ mt: 0.5 }}>
                {subline}
              </Typography>
            ) : null}
            <Box sx={{ display: "flex", flexWrap: "wrap", gap: 0.75, mt: 1.5 }}>
              {owned ? (
                <Pill tone="owned" icon={<CheckIcon />}>
                  {t("ownershipBadges.ownedTooltip")}
                </Pill>
              ) : null}
              {wishlisted ? (
                <Pill tone="wishlist" icon={<FavoriteIcon />}>
                  {t("ownershipBadges.wishlistTooltip")}
                </Pill>
              ) : null}
              {item.platformName ? <Pill icon={<VideogameAssetIcon />}>{item.platformName}</Pill> : null}
              {item.parentGame ? (
                <Pill icon={<ToysIcon />} to={parentGamePath(item.parentGame)}>
                  {t("toysToLife.pack.toyOf", { name: item.parentGame.name })}
                </Pill>
              ) : null}
              {item.igdbUrl ? (
                <Pill href={item.igdbUrl} title={t("games.about.viewOnIgdb")} icon={<OpenInNewIcon />}>
                  IGDB
                </Pill>
              ) : null}
              {item.manualUrl ? (
                <Pill href={item.manualUrl} title={t("toysToLife.pack.manualLabel")} icon={<MenuBookIcon />}>
                  {t("toysToLife.pack.manualLabel")}
                </Pill>
              ) : null}
            </Box>
          </Box>
        </Box>
      </Paper>
      <DetailColumns
        main={
          <>
            <Section id="about" title={t("games.detail.aboutTitle")}>
              {item.summary ? (
                <Box sx={{ color: "text.secondary", maxWidth: 900, mb: 2 }}>
                  <ExpandableText text={item.summary} />
                </Box>
              ) : null}
              <Facts
                facts={[
                  [t("toysToLife.pack.setNumberLabel"), item.setNumber],
                  [t("toysToLife.pack.packTypeLabel"), packTypeLabel(item.packType, t)],
                  [t("toysToLife.pack.franchiseLabel"), item.franchise],
                  [t("toysToLife.pack.seriesLabel"), item.series],
                  [t("toysToLife.pack.elementLabel"), item.element],
                  [t("toysToLife.pack.variantLabel"), item.variant],
                  [contentsLabel(item.line, t), item.minifigures],
                  [modelNumberLabel(item.line, t), item.modelNumber],
                  [t("toysToLife.pack.platformLabel"), item.platformName],
                ]}
              />
            </Section>
            <Section id="release-dates" title={t("toysToLife.pack.releaseDatesTitle")}>
              {item.releaseDates.length === 0 ? (
                <EmptyLine>{t("toysToLife.pack.noReleaseDates")}</EmptyLine>
              ) : (
                <Box
                  component="ul"
                  sx={{
                    listStyle: "none",
                    m: 0,
                    px: 1.75,
                    py: 0.5,
                    bgcolor: "background.paper",
                    border: 1,
                    borderColor: "divider",
                    borderRadius: 2,
                  }}
                >
                  {item.releaseDates.map((releaseDate, index) => (
                    <Box
                      component="li"
                      key={releaseDate.region}
                      sx={{
                        display: "grid",
                        gridTemplateColumns: "minmax(0, 1fr) auto",
                        columnGap: 1.5,
                        py: 0.75,
                        borderTop: index ? 1 : 0,
                        borderColor: "divider",
                        fontSize: 13.5,
                      }}
                    >
                      <span>{t(REGION_KEYS[releaseDate.region])}</span>
                      <Typography component="span" sx={{ fontSize: "inherit", fontVariantNumeric: "tabular-nums" }}>
                        {formatToyDate(releaseDate.date, i18n.resolvedLanguage ?? i18n.language)}
                      </Typography>
                    </Box>
                  ))}
                </Box>
              )}
            </Section>
            {item.parentGame === null ? <ToysToLifeWorksWith games={item.worksWith} /> : null}
          </>
        }
        side={
          <>
            <RatingSection
              name={`toy-${item.id}-rating`}
              rating={item.rating}
              onSave={(next) => setRating.mutateAsync(next)}
            />
            <ToysToLifeCollectionSection itemId={item.id} copies={item.copies} />
            <TagsSection
              tags={item.tags}
              onAttach={(tagId) => attachTag.mutateAsync(tagId)}
              onDetach={(tagId) => detachTag.mutateAsync(tagId)}
            />
            <NotesSection
              notes={notes}
              isCreating={createNote.isPending}
              onCreate={(body) => createNote.mutateAsync(body)}
              onUpdate={(noteId, body) => updateNote.mutateAsync({ noteId, body })}
              onDelete={(noteId) => deleteNote.mutateAsync(noteId)}
            />
          </>
        }
      />
    </Box>
  );
};

export default ToysToLifePackDetails;
