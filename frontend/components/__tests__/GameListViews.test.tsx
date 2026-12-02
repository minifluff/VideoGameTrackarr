import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { GameSummary } from "../../api/types";
import { GameCompactRows, GameOverviewRows, GameTable, GameTimelineRows } from "../GameListViews";

// jsdom doesn't implement ResizeObserver — GameTable needs it for its
// scroll-margin measurement and the virtualizer's row measuring.
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", ResizeObserverStub);

// jsdom has no layout, so every element's offsetHeight is 0 and the virtualizer
// thinks the whole list fits in the viewport. Table rows are ~48px tall in a
// real browser (30px cover + cell padding) — report that for rows so the
// mounted-row count actually proves virtualization.
const realOffsetHeight = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetHeight")?.get;
Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
  configurable: true,
  get() {
    if (this instanceof HTMLTableRowElement) return 48;
    return realOffsetHeight ? realOffsetHeight.call(this) : 0;
  },
});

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

  it("mounts only the visible rows for a long list", () => {
    const manyGames = Array.from({ length: 100 }, (_, index) =>
      makeGame({ id: index + 1, uuid: `uuid-${index + 1}`, name: `Game ${index + 1}` })
    );
    render(<GameTable {...rowProps(manyGames)} sort="name_asc" onSortChange={vi.fn()} />);

    // Header row + the rows near the viewport (16 visible at 48px in a 768px
    // viewport + overscan) — far fewer than 100.
    expect(screen.getAllByRole("row").length).toBeLessThan(40);
    expect(screen.getByRole("row", { name: "Game 1" })).toBeInTheDocument();
    // A game far down the list is not mounted at all.
    expect(screen.queryByRole("row", { name: "Game 100" })).not.toBeInTheDocument();
  });

  it("renders the first row flush under the header when the table sits below the page top", () => {
    // Regression test for the blank-section bug: the virtualizer's item
    // starts are document-relative (they begin at scrollMargin, the tbody's
    // document offset), so a table 350px down the page rendered a 350px top
    // spacer inside the tbody and pushed the first rows down by that much.
    // jsdom lays everything out at offset 0, so the tbody must report a
    // real-world top here for the bug to show.
    const rectSpy = vi
      .spyOn(Element.prototype, "getBoundingClientRect")
      .mockImplementation(function (this: Element) {
        const top = this instanceof HTMLTableSectionElement ? 350 : 0;
        return { x: 0, y: top, top, left: 0, bottom: 0, right: 0, width: 0, height: 0, toJSON: () => ({}) } as DOMRect;
      });
    try {
      const manyGames = Array.from({ length: 100 }, (_, index) =>
        makeGame({ id: index + 1, uuid: `uuid-${index + 1}`, name: `Game ${index + 1}` })
      );
      render(<GameTable {...rowProps(manyGames)} sort="name_asc" onSortChange={vi.fn()} />);

      // Only the bottom spacer exists — no top spacer pushing the rows down.
      expect(document.querySelectorAll("tbody tr[aria-hidden='true']")).toHaveLength(1);
      expect(screen.getByRole("row", { name: "Game 1" })).toBeInTheDocument();
    } finally {
      rectSpy.mockRestore();
    }
  });

  it("selection and row click work on a long list's visible rows", async () => {
    const manyGames = Array.from({ length: 100 }, (_, index) =>
      makeGame({ id: index + 1, uuid: `uuid-${index + 1}`, name: `Game ${index + 1}` })
    );
    const props = rowProps(manyGames);
    render(<GameTable {...props} selecting sort="name_asc" onSortChange={vi.fn()} />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("checkbox", { name: "Select Game 1" }));
    expect(props.onToggleSelect).toHaveBeenCalledWith(1);

    // Selecting mode is on, so a row click toggles selection instead of opening.
    await user.click(screen.getByRole("row", { name: "Game 2" }));
    expect(props.onToggleSelect).toHaveBeenCalledWith(2);
    expect(props.onOpen).not.toHaveBeenCalled();
  });

  it("updates the visible rows when the list shrinks", () => {
    const manyGames = Array.from({ length: 100 }, (_, index) =>
      makeGame({ id: index + 1, uuid: `uuid-${index + 1}`, name: `Game ${index + 1}` })
    );
    const props = rowProps(manyGames);
    const { rerender } = render(
      <GameTable {...props} sort="name_asc" onSortChange={vi.fn()} />
    );

    expect(screen.getByRole("row", { name: "Game 1" })).toBeInTheDocument();

    // A filter that leaves two games from the middle of the old list: only
    // those two mount, nothing stale from the long list remains.
    rerender(
      <GameTable {...props} games={[manyGames[49], manyGames[50]]} sort="name_asc" onSortChange={vi.fn()} />
    );
    expect(screen.getByRole("row", { name: "Game 50" })).toBeInTheDocument();
    expect(screen.getByRole("row", { name: "Game 51" })).toBeInTheDocument();
    expect(screen.queryByRole("row", { name: "Game 1" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("row").length).toBe(3);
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
  // Same June epochs as above, reused as added dates: a game released in 2000
  // but added in 2020 (and the reverse) proves which date the grouping uses.
  const addedNew = makeGame({
    id: 5,
    uuid: "uuid-5",
    igdbId: 500,
    name: "Added New",
    slug: "added-new",
    firstReleaseDate: 962409600,
    dateAdded: 1590969600,
    ownedPlatforms: ["PC"],
  });
  const addedOld = makeGame({
    id: 6,
    uuid: "uuid-6",
    igdbId: 600,
    name: "Added Old",
    slug: "added-old",
    firstReleaseDate: 1590969600,
    dateAdded: 962409600,
    ownedPlatforms: ["Switch"],
  });
  const addedSame = makeGame({
    id: 7,
    uuid: "uuid-7",
    igdbId: 700,
    name: "Added Same",
    slug: "added-same",
    firstReleaseDate: 963619200,
    dateAdded: 963619200,
    ownedPlatforms: ["Switch"],
  });

  it("groups by release year, newest first, Unknown last, keeping order within a year", () => {
    render(<GameTimelineRows {...rowProps([alpha, delta, beta, gamma])} sort="release_date_desc" />);

    const headings = screen.getAllByRole("heading").map((heading) => heading.textContent);
    expect(headings).toEqual(["2020", "2000", "Unknown"]);

    // Alpha and Delta share 2000 and stay in list order under that header.
    const alphaRow = screen.getByRole("button", { name: "Alpha" });
    const deltaRow = screen.getByRole("button", { name: "Delta" });
    expect(alphaRow.compareDocumentPosition(deltaRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("groups by release year oldest first for an ascending sort", () => {
    render(<GameTimelineRows {...rowProps([alpha, delta, beta, gamma])} sort="release_date_asc" />);

    const headings = screen.getAllByRole("heading").map((heading) => heading.textContent);
    expect(headings).toEqual(["2000", "2020", "Unknown"]);
  });

  it("groups by added year for a date-added sort, newest first", () => {
    // Added New was released in 2000 but added in 2020; Added Old is the
    // reverse — the added year, not the release year, decides the group.
    render(
      <GameTimelineRows {...rowProps([addedOld, addedNew, addedSame, gamma])} sort="date_added_desc" />
    );

    const headings = screen.getAllByRole("heading").map((heading) => heading.textContent);
    expect(headings).toEqual(["2020", "2000", "Unknown"]);

    // Added Old and Added Same share the 2000 added year and stay in list order.
    const oldRow = screen.getByRole("button", { name: "Added Old" });
    const sameRow = screen.getByRole("button", { name: "Added Same" });
    expect(oldRow.compareDocumentPosition(sameRow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("groups by added year oldest first for an ascending date-added sort", () => {
    render(
      <GameTimelineRows {...rowProps([addedOld, addedNew, addedSame, gamma])} sort="date_added_asc" />
    );

    const headings = screen.getAllByRole("heading").map((heading) => heading.textContent);
    expect(headings).toEqual(["2000", "2020", "Unknown"]);
  });

  it("groups by release year for a non-date sort, following its direction", () => {
    // Name A-Z is ascending, so the release years run oldest first.
    render(<GameTimelineRows {...rowProps([alpha, delta, beta, gamma])} sort="name_asc" />);

    const headings = screen.getAllByRole("heading").map((heading) => heading.textContent);
    expect(headings).toEqual(["2000", "2020", "Unknown"]);
  });

  it("opens the game on row click", async () => {
    const props = rowProps([alpha, delta, beta, gamma]);
    render(<GameTimelineRows {...props} sort="release_date_desc" />);
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Beta" }));

    expect(props.onOpen).toHaveBeenCalledWith(beta);
  });
});
