import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "@mui/material/styles";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GameSummary } from "../../api/types";
import { createM3Theme } from "../../theme/createM3Theme";
import GameList from "../GameList";

// jsdom doesn't implement ResizeObserver — VirtualGameGrid needs it for its
// scroll-margin measurement and the virtualizer's row measuring.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

// Release dates are June timestamps so getReleaseYear (local time) lands on the same
// year in every timezone: 2000-06-01 and 2020-06-01 UTC.
const mockGames: GameSummary[] = [
  {
    id: 1,
    uuid: "uuid-1",
    igdbId: 100,
    name: "Alpha",
    slug: "alpha",
    coverUrl: null,
    spineUrl: null,
    category: "main_game",
    firstReleaseDate: 962409600,
    owned: true,
    wishlisted: false,
    playStatus: "playing",
    rating: 8.5,
    isOnSale: false,
    autoDiscovered: false,
    hideFromPublic: false,
    ownedPlatforms: ["PC"],
  },
  {
    id: 2,
    uuid: "uuid-2",
    igdbId: 200,
    name: "Beta",
    slug: "beta",
    coverUrl: null,
    spineUrl: null,
    category: "remaster",
    firstReleaseDate: 1590969600,
    owned: false,
    wishlisted: true,
    playStatus: "backlog",
    rating: null,
    isOnSale: false,
    autoDiscovered: false,
    hideFromPublic: false,
    ownedPlatforms: ["Switch"],
  },
  {
    id: 3,
    uuid: "uuid-3",
    igdbId: null,
    name: "Gamma",
    slug: "gamma",
    coverUrl: null,
    spineUrl: null,
    category: null,
    firstReleaseDate: null,
    owned: false,
    wishlisted: false,
    playStatus: null,
    rating: null,
    isOnSale: false,
    autoDiscovered: false,
    hideFromPublic: false,
    ownedPlatforms: [],
  },
];

// The page reads its data through these hooks; everything else in each module stays
// real (importOriginal passthrough), so ManageTagsDialog's tag hooks and the rest
// keep working when their modules load.
vi.mock("../../hooks/useGames", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../hooks/useGames")>()),
  useGames: () => ({ data: mockGames, isLoading: false, isFetching: false }),
  useDeleteGame: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("../../hooks/usePlatforms", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../hooks/usePlatforms")>()),
  useLibraryPlatforms: () => ({ data: [], isSuccess: true }),
}));
vi.mock("../../hooks/useGameModes", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../hooks/useGameModes")>()),
  useGameModes: () => ({ data: [] }),
}));
vi.mock("../../hooks/useGenres", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../hooks/useGenres")>()),
  useGenres: () => ({ data: [], isSuccess: true }),
}));
vi.mock("../../hooks/useStorefronts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../hooks/useStorefronts")>()),
  useStorefronts: () => ({ data: [] }),
}));
vi.mock("../../hooks/useTags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../hooks/useTags")>()),
  useTags: () => ({ data: [], isSuccess: true }),
}));
vi.mock("../../hooks/useCatalogBrowse", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../hooks/useCatalogBrowse")>()),
  useCollections: () => ({ data: [], isSuccess: true }),
  useFranchises: () => ({ data: [], isSuccess: true }),
}));
vi.mock("../../theme/AppearanceProvider", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../theme/AppearanceProvider")>()),
  useAppearance: () => ({ cardSize: 1 }),
}));

const theme = createM3Theme("light", "normal");

function renderGameList() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider theme={theme}>
          <GameList />
        </ThemeProvider>
      </QueryClientProvider>
    </MemoryRouter>
  );
}

describe("GameList views", () => {
  beforeEach(() => {
    // useLocalPreference keeps the view in localStorage; the test setup only clears
    // sessionStorage, so one test's view would leak into the next.
    window.localStorage.clear();
  });

  it("shows the Covers grid by default", () => {
    renderGameList();

    // Covers: GameCards render the names; no table view.
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText("Beta")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("remembers a stored Table view across visits", () => {
    window.localStorage.setItem("vgt.pref.games.view", JSON.stringify("table"));
    renderGameList();

    expect(screen.getByRole("table", { name: "Games" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Name" })).toBeInTheDocument();
    expect(screen.getByText("Alpha")).toBeInTheDocument();
  });

  it("remembers a stored Timeline view across visits", () => {
    window.localStorage.setItem("vgt.pref.games.view", JSON.stringify("timeline"));
    renderGameList();

    // The page title is an h1; the timeline year headers are h6. The default
    // sort is name A-Z (ascending), so the release years run oldest first.
    const headings = screen.getAllByRole("heading", { level: 6 }).map((heading) => heading.textContent);
    expect(headings).toEqual(["2000", "2020", "Unknown"]);
  });

  it("persists a view picked in Options across a fresh visit", async () => {
    const { unmount } = renderGameList();
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Options" }));
    await user.click(screen.getByRole("menuitem", { name: "Compact" }));

    expect(window.localStorage.getItem("vgt.pref.games.view")).toBe(JSON.stringify("compact"));
    // The switch already took effect: the compact rows render and the covers grid's
    // "No cover" placeholders are gone.
    expect(screen.queryByText("No cover")).not.toBeInTheDocument();

    // A fresh visit reads the stored view back.
    unmount();
    renderGameList();
    await user.click(screen.getByRole("button", { name: "Options" }));
    expect(screen.getByRole("menuitem", { name: "Compact" })).toHaveClass("Mui-selected");
  });

  it("disables the card-size slider once a row view is picked", async () => {
    renderGameList();
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Options" }));
    await user.click(screen.getByRole("menuitem", { name: "Overview" }));

    // The menu closed on pick; reopen it to check the slider.
    await user.click(screen.getByRole("button", { name: "Options" }));
    expect(screen.getByRole("slider", { name: "Game card size" })).toBeDisabled();
    // And the Overview rows render instead of the covers grid.
    expect(screen.getByText("2000 · Main Game · PC")).toBeInTheDocument();
  });

  it("ignores a stored view it does not know and falls back to Covers", () => {
    window.localStorage.setItem("vgt.pref.games.view", JSON.stringify("carousel"));
    renderGameList();

    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});
