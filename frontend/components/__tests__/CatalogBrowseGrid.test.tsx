import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "@mui/material/styles";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createM3Theme } from "../../theme/createM3Theme";
import type { GameSummary } from "../../api/types";
import CatalogBrowseGrid from "../CatalogBrowseGrid";

// Rest-typed so the factory's lazy wrapper below typechecks: the wrapper must
// not dereference this at factory time (hoisted factories run before this
// initializer), only when the query actually calls it.
let games: GameSummary[] = [];

vi.mock("../../hooks/useGames", () => ({ useGames: () => ({ data: games, isLoading: false }) }));

vi.mock("../../hooks/useCatalogBrowse", () => ({
  useCollections: () => ({ data: [], isSuccess: true }),
  useFranchises: () => ({ data: [], isSuccess: true }),
  useCollectionAddons: () => ({ data: [], isLoading: false }),
  useFranchiseAddons: () => ({ data: [], isLoading: false }),
  usePlatformAddons: () => ({ data: [], isLoading: false }),
}));

vi.mock("../../hooks/usePlatforms", () => ({
  useLibraryPlatforms: () => ({ data: [], isSuccess: true }),
}));
vi.mock("../../hooks/useTags", () => ({ useTags: () => ({ data: [], isSuccess: true }) }));
vi.mock("../../hooks/useGenres", () => ({ useGenres: () => ({ data: [], isSuccess: true }) }));
vi.mock("../../hooks/useGameModes", () => ({ useGameModes: () => ({ data: [] }) }));
vi.mock("../../hooks/useStorefronts", () => ({ useStorefronts: () => ({ data: [] }) }));

vi.mock("../../hooks/useCatalogResync", () => ({
  useCatalogResyncStatus: () => ({ data: undefined }),
  useStartCollectionResync: () => ({ mutate: vi.fn(), isPending: false }),
  useStartFranchiseResync: () => ({ mutate: vi.fn(), isPending: false }),
  useAcknowledgeCatalogResyncStatus: () => ({ mutate: vi.fn(), isPending: false }),
}));

// Render every card plainly — virtualisation isn't what's under test here.
vi.mock("../VirtualGameGrid", () => ({
  default: <T,>({
    items,
    getKey,
    renderItem,
  }: {
    items: T[];
    getKey: (item: T) => number;
    renderItem: (item: T) => ReactNode;
  }) => (
    <div>
      {items.map((item) => (
        <div key={getKey(item)} data-testid="grid-item">
          {renderItem(item)}
        </div>
      ))}
    </div>
  ),
}));

function game(
  id: number,
  name: string,
  owned: boolean,
  wishlisted: boolean,
  autoDiscovered: boolean
): GameSummary {
  return {
    id,
    uuid: `uuid-${id}`,
    igdbId: 1000 + id,
    name,
    slug: name.toLowerCase().replace(/ /g, "-"),
    coverUrl: null,
    spineUrl: null,
    category: "main_game",
    firstReleaseDate: null,
    owned,
    wishlisted,
    playStatus: null,
    rating: null,
    isOnSale: false,
    autoDiscovered,
    hideFromPublic: false,
    ownedPlatforms: [],
  };
}

// GameCard reads M3-specific theme roles that only exist once wrapped in the
// app's real createM3Theme (see GameCard.test.tsx).
const theme = createM3Theme("light", "normal");

function renderGrid() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ThemeProvider theme={theme}>
          <CatalogBrowseGrid
            kindLabel="Collection"
            name="Test Collection"
            entityId={7}
            isLoading={false}
            resyncKind="collection"
            slug="test-collection"
            resyncLabel="Resync"
          />
        </ThemeProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

const showMissingToggle = () => screen.getByRole("switch", { name: "Show missing" });

describe("CatalogBrowseGrid show missing", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    localStorage.clear();
    games = [
      game(1, "Owned Game", true, false, false),
      game(2, "Wishlisted Game", false, true, false),
      game(3, "Missing Game", false, false, true),
    ];
  });

  it("hides missing games by default", () => {
    renderGrid();

    expect(screen.getByText("Owned Game")).toBeInTheDocument();
    expect(screen.getByText("Wishlisted Game")).toBeInTheDocument();
    expect(screen.queryByText("Missing Game")).not.toBeInTheDocument();
    expect(showMissingToggle()).not.toBeChecked();
  });

  it("shows missing games when the toggle is on", async () => {
    const user = userEvent.setup();
    renderGrid();

    await user.click(showMissingToggle());

    expect(await screen.findByText("Missing Game")).toBeInTheDocument();
    expect(showMissingToggle()).toBeChecked();
    expect(localStorage.getItem("vgt.pref.catalogBrowse.showMissing")).toBe("true");
  });

  it("shows missing games on first render when a previous visit left it on", () => {
    localStorage.setItem("vgt.pref.catalogBrowse.showMissing", "true");
    renderGrid();

    expect(screen.getByText("Missing Game")).toBeInTheDocument();
    expect(showMissingToggle()).toBeChecked();
  });

  it("keeps missing games hidden after toggling back off and revisiting", async () => {
    const user = userEvent.setup();
    const { unmount } = renderGrid();

    await user.click(showMissingToggle());
    expect(await screen.findByText("Missing Game")).toBeInTheDocument();
    await user.click(showMissingToggle());
    expect(screen.queryByText("Missing Game")).not.toBeInTheDocument();
    expect(localStorage.getItem("vgt.pref.catalogBrowse.showMissing")).toBe("false");

    unmount();
    renderGrid();

    expect(screen.queryByText("Missing Game")).not.toBeInTheDocument();
    expect(showMissingToggle()).not.toBeChecked();
  });
});
