import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { ThemeProvider } from "@mui/material/styles";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { createM3Theme } from "../../theme/createM3Theme";
import type { DashboardStats, GameSummary } from "../../api/types";
import DashboardPage from "../DashboardPage";

// Same pattern as DashboardPageWishlisted.test.tsx: the dashboard stats are
// stubbed with a module-level variable the tests set per case; every other
// dashboard query has no server in jsdom and fails into its placeholder state.
let stats: DashboardStats | undefined;

vi.mock("../../hooks/useDashboard", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../hooks/useDashboard")>();
  return {
    ...actual,
    useDashboardStats: () => ({ data: stats, isLoading: false }),
  };
});

const theme = createM3Theme("light", "normal");

function renderDashboard() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <ThemeProvider theme={theme}>
        <MemoryRouter initialEntries={["/"]}>
          <DashboardPage />
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

const playingGame = (id: number, name: string): GameSummary => ({
  id,
  uuid: `uuid-${id}`,
  igdbId: 100 + id,
  name,
  slug: name.toLowerCase().replace(/ /g, "-"),
  coverUrl: null,
  spineUrl: null,
  category: "main_game",
  firstReleaseDate: null,
  owned: true,
  wishlisted: false,
  playStatus: "playing",
  rating: null,
  isOnSale: false,
  autoDiscovered: false,
  hideFromPublic: false,
  ownedPlatforms: ["PlayStation 5"],
});

function statsWithNowPlaying(nowPlaying: GameSummary[]): DashboardStats {
  return {
    totalOwned: nowPlaying.length,
    totalWishlisted: 0,
    totalTracked: nowPlaying.length,
    totalPlaytimeMinutes: 0,
    averageRating: null,
    playStatusBreakdown: { playing: nowPlaying.length },
    platformBreakdown: [],
    genreBreakdown: [],
    formatBreakdown: [],
    recentlyAdded: [],
    recentlyPlayed: [],
    nowPlaying,
    wishlistedGames: [],
    wishlistedPhysicalGames: [],
  };
}

describe("DashboardPage Now Playing section", () => {
  it("renders the playing games from the stats payload, in order", async () => {
    stats = statsWithNowPlaying([playingGame(1, "Alpha"), playingGame(2, "Zulu")]);
    renderDashboard();

    expect(await screen.findByText("Now playing")).toBeInTheDocument();
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText("Zulu")).toBeInTheDocument();
    // Same order as the payload (A-Z), not whatever the list happened to fetch.
    const bodyText = document.body.textContent ?? "";
    expect(bodyText.indexOf("Alpha")).toBeLessThan(bodyText.indexOf("Zulu"));
  });

  it("shows the empty state when nothing is playing", async () => {
    stats = statsWithNowPlaying([]);
    renderDashboard();

    expect(await screen.findByText("Now playing")).toBeInTheDocument();
    expect(screen.getByText("Nothing marked Playing yet.")).toBeInTheDocument();
  });
});
