import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { GameSummary } from "../../api/types";
import { GameCompactRows, GameOverviewRows, GameTable, GameTimelineRows } from "../GameListViews";

// Release dates are June timestamps so getReleaseYear (local time) lands on the same
// year in every timezone: 2000-06-01, 2020-06-01 and 2000-06-15 UTC.
const makeGame = (overrides: Partial<GameSummary>): GameSummary => ({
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
  isOnSale: true,
  autoDiscovered: false,
  hideFromPublic: false,
  ownedPlatforms: ["PC", "PS5"],
  ...overrides,
});

const alpha = makeGame({});
const beta = makeGame({
  id: 2,
  uuid: "uuid-2",
  igdbId: 200,
  name: "Beta",
  slug: "beta",
  coverUrl: "https://images.igdb.com/cover.jpg",
  category: "remaster",
  firstReleaseDate: 1590969600,
  owned: false,
  wishlisted: true,
  playStatus: "backlog",
  rating: null,
  isOnSale: false,
  ownedPlatforms: ["Switch"],
});
const gamma = makeGame({
  id: 3,
  uuid: "uuid-3",
  igdbId: null,
  name: "Gamma",
  slug: "gamma",
  category: null,
  firstReleaseDate: null,
  owned: false,
  wishlisted: false,
  playStatus: null,
  rating: 7,
  isOnSale: false,
  ownedPlatforms: [],
});
const delta = makeGame({
  id: 4,
  uuid: "uuid-4",
  igdbId: 400,
  name: "Delta",
  slug: "delta",
  category: "standalone_expansion",
  firstReleaseDate: 963619200,
  owned: true,
  wishlisted: false,
  playStatus: "completed",
  rating: null,
  isOnSale: false,
  ownedPlatforms: ["Switch"],
});

function rowProps(games: GameSummary[] = [alpha, beta, gamma]) {
  return {
    games,
    onOpen: vi.fn(),
    selecting: false,
    selectedIds: new Set<number>(),
    onToggleSelect: vi.fn(),
  };
}

describe("GameTable", () => {
  it("renders every column and the game's fields", () => {
    render(
      <GameTable {...rowProps()} sort="name_asc" onSortChange={vi.fn()} />
    );

    for (const header of ["Name", "Library", "Type", "Year", "Platforms", "Play Status", "Rating", "Labels"]) {
      expect(screen.getByRole("columnheader", { name: header })).toBeInTheDocument();
    }
    expect(screen.getByRole("table", { name: "Games" })).toBeInTheDocument();
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText("2000")).toBeInTheDocument();
    expect(screen.getByText("2020")).toBeInTheDocument();
    expect(screen.getByText("PC, PS5")).toBeInTheDocument();
    expect(screen.getByText("8.5/10")).toBeInTheDocument();
    expect(screen.getByText("Playing")).toBeInTheDocument();
    expect(screen.getByText("On Sale")).toBeInTheDocument();
    // Gamma has no IGDB id and isn't missing: the Custom chip.
    expect(screen.getByText("Custom")).toBeInTheDocument();
    // Gamma has no platforms: the empty placeholder.
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
  });

  it("sorts by a new column's default direction and flips the current one", async () => {
    const onSortChange = vi.fn();
    render(
      <GameTable {...rowProps()} sort="name_asc" onSortChange={onSortChange} />
    );
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Year" }));
    expect(onSortChange).toHaveBeenCalledWith("release_date_asc");

    await user.click(screen.getByRole("button", { name: "Name" }));
    expect(onSortChange).toHaveBeenCalledWith("name_desc");
  });

  it("opens the game on row click", async () => {
    const props = rowProps();
    render(<GameTable {...props} sort="name_asc" onSortChange={vi.fn()} />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("row", { name: "Alpha" }));

    expect(props.onOpen).toHaveBeenCalledWith(alpha);
  });

  it("toggles selection instead of opening while selecting", async () => {
    const props = rowProps();
    render(
      <GameTable {...props} selecting sort="name_asc" onSortChange={vi.fn()} />
    );
    const user = userEvent.setup();

    expect(screen.getByRole("checkbox", { name: "Select Alpha" })).toBeInTheDocument();
    await user.click(screen.getByRole("row", { name: "Alpha" }));

    expect(props.onToggleSelect).toHaveBeenCalledWith(1);
    expect(props.onOpen).not.toHaveBeenCalled();
  });
});

describe("GameOverviewRows", () => {
  it("shows the cover, facts line and chips beside each game", () => {
    render(<GameOverviewRows {...rowProps()} />);

    expect(screen.getByText("2000 · Main Game · PC, PS5")).toBeInTheDocument();
    expect(screen.getByText("2020 · Remaster · Switch")).toBeInTheDocument();
    expect(screen.getByText("Playing")).toBeInTheDocument();
    expect(screen.getByText("Backlog")).toBeInTheDocument();
    expect(screen.getByText("On Sale")).toBeInTheDocument();
    expect(screen.getByText("8.5/10")).toBeInTheDocument();
    expect(screen.getByText("7/10")).toBeInTheDocument();
  });

  it("opens the game on row click", async () => {
    const props = rowProps();
    render(<GameOverviewRows {...props} />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Beta" }));

    expect(props.onOpen).toHaveBeenCalledWith(beta);
  });
});

describe("GameCompactRows", () => {
  it("shows name, platforms, year and play status with no cover art", () => {
    render(<GameCompactRows {...rowProps()} />);

    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.getByText("PC, PS5")).toBeInTheDocument();
    expect(screen.getByText("2000")).toBeInTheDocument();
    expect(screen.getByText("2020")).toBeInTheDocument();
    expect(screen.getByText("Playing")).toBeInTheDocument();
    // Beta carries a cover URL and the compact rows still render no image.
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("opens the game on row click", async () => {
    const props = rowProps();
    render(<GameCompactRows {...props} />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Gamma" }));

    expect(props.onOpen).toHaveBeenCalledWith(gamma);
  });
});

describe("GameTimelineRows", () => {
  it("groups by year, newest first, Unknown last, keeping order within a year", () => {
    render(<GameTimelineRows {...rowProps([alpha, delta, beta, gamma])} />);

    const headings = screen.getAllByRole("heading").map((heading) => heading.textContent);
    expect(headings).toEqual(["2020", "2000", "Unknown"]);

    // Alpha and Delta share 2000 and stay in list order under that header.
    const alphaRow = screen.getByRole("button", { name: "Alpha" });
    const deltaRow = screen.getByRole("button", { name: "Delta" });
    expect(alphaRow.compareDocumentPosition(deltaRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("opens the game on row click", async () => {
    const props = rowProps([alpha, delta, beta, gamma]);
    render(<GameTimelineRows {...props} />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Beta" }));

    expect(props.onOpen).toHaveBeenCalledWith(beta);
  });
});
