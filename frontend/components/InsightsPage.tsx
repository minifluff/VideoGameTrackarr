import Divider from "@mui/material/Divider";
import Typography from "@mui/material/Typography";
import { useTranslation } from "react-i18next";
import { useAttentionCounts } from "../hooks/useInsights";
import GameStatsSection from "./GameStatsSection";
import HardwareStatsSection from "./HardwareStatsSection";
import { StatTile, TileGrid } from "./Stats";

const InsightsPage = () => {
  const { t } = useTranslation();
  // The tiles only render the counts, so they read the light attention-counts
  // query instead of the four full lists.
  const { data: attentionCounts } = useAttentionCounts();

  const subPages = [
    { to: "/insights/missing-addons", label: t("nav.missingAddons"), value: attentionCounts?.missingAddons },
    { to: "/insights/duplicates", label: t("nav.duplicates"), value: attentionCounts?.duplicates },
    { to: "/insights/orphaned-accessories", label: t("nav.orphanedAccessories"), value: attentionCounts?.orphans },
    { to: "/insights/on-sale", label: t("nav.onSale"), value: attentionCounts?.onSale },
  ];

  return (
    <>
      <Typography variant="h5" component="h2" gutterBottom>
        {t("insights.page.gamesHeading")}
      </Typography>
      <GameStatsSection />

      <Divider sx={{ my: 3 }} />

      <Typography variant="h5" component="h2" gutterBottom>
        {t("insights.page.hardwareHeading")}
      </Typography>
      <HardwareStatsSection />

      <Divider sx={{ my: 3 }} />

      <Typography variant="h5" component="h2" gutterBottom>
        {t("insights.page.moreHeading")}
      </Typography>
      <TileGrid>
        {subPages.map((page) => (
          <StatTile key={page.to} label={page.label} value={page.value ?? "–"} to={page.to} quiet={page.value === 0} />
        ))}
      </TileGrid>
    </>
  );
};

export default InsightsPage;
