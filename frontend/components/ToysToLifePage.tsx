import { useMemo } from "react";
import Box from "@mui/material/Box";
import { useTranslation } from "react-i18next";
import type { ToysToLifeLine } from "../api/types";
import { useToysToLifeLines } from "../hooks/useToysToLife";
import { DEFAULT_LOGO_BACKGROUND, LINE_LOGO_BACKGROUNDS, LINE_LOGOS } from "../utils/toysToLife";
import CatalogIndexGrid from "./CatalogIndexGrid";
import FlatTile from "./FlatTile";

interface LineEntry extends ToysToLifeLine {
  id: number;
}

// A line's card: its logo on the well it's made for (dark for LEGO Dimensions, light for
// Disney Infinity's black lettering), the same in light and dark mode, with its pack and
// collection counts.
const LineCard = ({ line, onClick }: { line: LineEntry; onClick: () => void }) => {
  const { t } = useTranslation();
  const logo = LINE_LOGOS[line.slug];
  return (
    <FlatTile
      name={line.name}
      onClick={onClick}
      mediaSx={{ aspectRatio: "16 / 9", bgcolor: LINE_LOGO_BACKGROUNDS[line.slug] ?? DEFAULT_LOGO_BACKGROUND }}
      lines={[
        t("toysToLife.packCount", { count: line.packCount }),
        t("toysToLife.collectionSummary", { owned: line.ownedCount, wishlist: line.wishlistCount }),
      ]}
      media={
        logo ? (
          <Box
            component="img"
            src={logo}
            alt=""
            sx={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain", p: 2, boxSizing: "border-box" }}
          />
        ) : (
          <Box sx={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", color: "#fff", fontWeight: 650, p: 2 }}>
            {line.name}
          </Box>
        )
      }
    />
  );
};

// Toys to Life: a card per line (LEGO Dimensions, Disney Infinity, amiibo), each opening its
// packs. (Upstream's page also offers a table view via its newer CatalogIndexGrid; this fork's
// grid is the simpler card one its Collections/Series/Platforms pages use.)
const ToysToLifePage = () => {
  const { t } = useTranslation();
  const { data: lines, isLoading } = useToysToLifeLines();
  // CatalogIndexGrid keys entries by a numeric id; lines are known by their slug.
  const entries = useMemo(() => lines?.map((line, index): LineEntry => ({ ...line, id: index })), [lines]);

  return (
    <CatalogIndexGrid
      title={t("nav.toysToLife")}
      stateKey="toysToLife"
      emptyMessage={t("toysToLife.linesPage.emptyMessage")}
      searchLabel={t("toysToLife.linesPage.searchLabel")}
      searchPlaceholder={t("toysToLife.linesPage.searchPlaceholder")}
      entries={entries}
      isLoading={isLoading}
      getKey={(line) => line.slug}
      getCount={(line) => line.packCount}
      getHref={(line) => `/toys-to-life/${line.slug}`}
      renderCard={(line, onClick) => <LineCard line={line} onClick={onClick} />}
    />
  );
};

export default ToysToLifePage;
