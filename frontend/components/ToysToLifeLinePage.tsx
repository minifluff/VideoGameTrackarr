import Typography from "@mui/material/Typography";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useToysToLifeItems, useToysToLifeLines } from "../hooks/useToysToLife";
import { LINE_NOTICE_KEYS, packTypeLabel, toyPath } from "../utils/toysToLife";
import CatalogIndexGrid from "./CatalogIndexGrid";
import HardwareCard from "./HardwareCard";
import NotFoundPage from "./NotFoundPage";

// A line's packs (every starter kit included, one per platform), each opening its own page.
// (Upstream's page adds an ownership/pack-type/series/game filter bar and a table view via
// its newer CatalogIndexGrid; this fork's grid is the simpler search/sort card grid its
// Collections/Series/Platforms pages use, so the packs are browsed the same way here.)
const ToysToLifeLinePage = () => {
  const { t } = useTranslation();
  const { line } = useParams<{ line: string }>();
  const { data: items, isLoading, isError } = useToysToLifeItems(line);
  const { data: lines } = useToysToLifeLines();
  const lineName = lines?.find((entry) => entry.slug === line)?.name;
  const noticeKey = line ? LINE_NOTICE_KEYS[line] : undefined;

  if (isError) {
    return (
      <NotFoundPage
        title={t("errors.toysToLifeLineNotFoundTitle")}
        message={t("errors.notFoundMessage")}
        actionLabel={t("errors.backTo", { page: t("nav.toysToLife") })}
        actionTo="/toys-to-life"
      />
    );
  }

  return (
    <>
      <CatalogIndexGrid
        title={lineName ?? t("nav.toysToLife")}
        stateKey={`toysToLife.${line}`}
        emptyMessage={t("toysToLife.linePage.emptyMessage")}
        searchLabel={t("toysToLife.linePage.searchLabel")}
        searchPlaceholder={t("toysToLife.linePage.searchPlaceholder")}
        entries={items}
        isLoading={isLoading}
        getHref={toyPath}
        getCount={() => 0}
        renderCard={(item, onClick) => (
          <HardwareCard
            name={item.name}
            // amiibo show their series, Skylanders their element, which tell the many
            // same-named figures apart; packs their set number.
            subtitle={`${packTypeLabel(item.packType, t)} · ${item.series ?? item.element ?? item.setNumber}`}
            imageUrl={item.imageUrl}
            owned={item.owned}
            wishlisted={item.wishlisted}
            ownedQuantity={item.owned ? 1 : 0}
            onClick={onClick}
          />
        )}
      />
      {noticeKey ? (
        <Typography variant="caption" component="p" sx={{ color: "text.secondary", textAlign: "center", mt: 3, mb: 1 }}>
          {t(noticeKey)}
        </Typography>
      ) : null}
    </>
  );
};

export default ToysToLifeLinePage;
