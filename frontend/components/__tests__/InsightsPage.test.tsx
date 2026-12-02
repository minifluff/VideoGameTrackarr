import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { AttentionCounts, DashboardStats, HardwareStats } from "../../api/types";
import InsightsPage from "../InsightsPage";

let gameStats: DashboardStats | undefined;
let hardwareStats: HardwareStats | undefined;
let attentionCounts: AttentionCounts | undefined;

vi.mock("../../hooks/useDashboard", () => ({
  useDashboardStats: () => ({ data: gameStats, isLoading: false }),
}));

vi.mock("../../hooks/usePlatforms", () => ({
  usePlatforms: () => ({ data: [] }),
}));

vi.mock("../../hooks/useGenres", () => ({
  useGenres: () => ({ data: [] }),
}));

vi.mock("../../hooks/useHardwareStats", () => ({
  useHardwareStats: () => ({ data: hardwareStats, isLoading: false }),
}));

vi.mock("../../hooks/useInsights", () => ({
  useAttentionCounts: () => ({ data: attentionCounts }),
}));

vi.mock("../../theme/CurrencyProvider", () => ({
  useCurrency: () => ({ currency: "CAD" }),
}));

describe("InsightsPage", () => {
  it("shows the More section with the sub-page counts from the attention-counts query", () => {
    gameStats = {
      totalOwned: 10,
      totalWishlisted: 3,
      totalTracked: 13,
      totalPlaytimeMinutes: 60,
      averageRating: null,
      playStatusBreakdown: {},
      platformBreakdown: [],
      genreBreakdown: [],
      formatBreakdown: [],
      recentlyAdded: [],
      recentlyPlayed: [],
      nowPlaying: [],
      wishlistedGames: [],
      wishlistedPhysicalGames: [],
    } as DashboardStats;
    hardwareStats = {
      ownedConsoles: 1,
      ownedAccessories: 0,
      wishlistHardware: 0,
      collectionValue: 0,
      manufacturerDistribution: [],
      platformDistribution: [],
      recentlyAdded: [],
    } as HardwareStats;
    attentionCounts = { missingAddons: 2, duplicates: 1, orphans: 0, onSale: 3 };

    render(
      <MemoryRouter>
        <InsightsPage />
      </MemoryRouter>
    );

    expect(screen.getByRole("heading", { name: "Games" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Hardware" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "More insights" })).toBeInTheDocument();
    const missingAddonsTile = screen.getByRole("link", { name: /Missing Addons/ });
    expect(missingAddonsTile).toHaveAttribute("href", "/insights/missing-addons");
    expect(missingAddonsTile.textContent).toContain("2");
    const duplicatesTile = screen.getByRole("link", { name: /Duplicates/ });
    expect(duplicatesTile).toHaveAttribute("href", "/insights/duplicates");
    expect(duplicatesTile.textContent).toContain("1");
    const orphansTile = screen.getByRole("link", { name: /Orphaned Accessories/ });
    expect(orphansTile).toHaveAttribute("href", "/insights/orphaned-accessories");
    expect(orphansTile.textContent).toContain("0");
    const onSaleTile = screen.getByRole("link", { name: /On Sale/ });
    expect(onSaleTile).toHaveAttribute("href", "/insights/on-sale");
    expect(onSaleTile.textContent).toContain("3");
  });
});
