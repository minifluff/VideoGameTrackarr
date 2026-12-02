import { fireEvent, render, screen } from "@testing-library/react";
import { ThemeProvider } from "@mui/material/styles";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GameAboutData } from "../../api/types";
import { createM3Theme } from "../../theme/createM3Theme";
import { StoreRegionProvider } from "../../theme/StoreRegionProvider";
import GameAboutSection from "../GameAboutSection";

const baseGame: GameAboutData = {
  name: "Sword Art Online: Fractured Daydream",
  category: "main_game",
  igdbId: 1,
  igdbUrl: null,
  firstReleaseDate: 1728000000,
  summary: null,
  storyline: null,
  edition: null,
  rating: null,
  igdbRating: null,
  igdbRatingCount: null,
  parentGameId: null,
  parentGameName: null,
  parentGameSlug: null,
  parentGameUuid: null,
  displayParentGameId: null,
  displayParentGameName: null,
  displayParentGameSlug: null,
  displayParentGameUuid: null,
  externalParentName: null,
  externalParentIgdbUrl: null,
  genres: [],
  companies: [
    {
      id: 1,
      name: "Bandai Namco Entertainment",
      slug: "bandai-namco-entertainment",
      logoUrl: "https://example.com/bandai-logo.png",
      role: "publisher",
    },
    {
      id: 2,
      name: "Dimps",
      slug: "dimps",
      logoUrl: null,
      role: "developer",
    },
  ],
  franchises: [],
  collections: [],
  platforms: [
    {
      id: 1,
      igdbId: 130,
      name: "Nintendo Switch",
      slug: "switch",
      abbreviation: "Switch",
      spineTemplateUrl: null,
      caseHeightMm: null,
      caseSpineMm: null,
      spineColor: null,
      spineIcon: null,
      spineIconUrl: null,
      gameCount: 0,
    },
    {
      id: 2,
      igdbId: 167,
      name: "Sony Playstation 5",
      slug: "ps5",
      abbreviation: "PS5",
      spineTemplateUrl: null,
      caseHeightMm: null,
      caseSpineMm: null,
      spineColor: null,
      spineIcon: null,
      spineIconUrl: null,
      gameCount: 0,
    },
  ],
  screenshotUrls: [],
  artworkUrls: [],
  videos: [],
  releaseDates: [
    {
      id: 1,
      date: 1728000000,
      human: "Oct 04, 2024",
      platformName: "Nintendo Switch",
      releaseRegion: "worldwide",
    },
    {
      id: 2,
      date: 1727740800,
      human: "Oct 01, 2024",
      platformName: "Nintendo Switch",
      releaseRegion: "worldwide",
    },
  ],
  igdbStatus: null,
  gameModes: ["Single player", "Multiplayer"],
  ageRatings: {},
  timeToBeat: null,
  steamStoreUrl: null,
  xboxStoreUrl: null,
  playstationStoreUrl: null,
  nintendoStoreUrl: null,
  epicGamesStoreUrl: null,
  gogStoreUrl: null,
};

function renderSection(game: GameAboutData) {
  return render(
    <ThemeProvider theme={createM3Theme("light", "normal")}>
      <MemoryRouter>
        <StoreRegionProvider>
          <GameAboutSection game={game} />
        </StoreRegionProvider>
      </MemoryRouter>
    </ThemeProvider>
  );
}

// This test environment (Node 26 + jsdom) has no usable localStorage, so give the provider
// a small in-memory one.
function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(key) ?? null,
    key: (index) => Array.from(items.keys())[index] ?? null,
    removeItem: (key) => void items.delete(key),
    setItem: (key, value) => void items.set(key, String(value)),
  };
}

describe("GameAboutSection platforms and companies", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows company names with no logo images", () => {
    const { container } = renderSection(baseGame);

    expect(screen.getByText(/Published by:/)).toBeInTheDocument();
    expect(screen.getByText(/Bandai Namco Entertainment/)).toBeInTheDocument();
    expect(screen.getByText(/Developed by:/)).toBeInTheDocument();
    expect(screen.getByText(/Dimps/)).toBeInTheDocument();
    // No store links, screenshots, or artwork in this fixture, so any img would be a
    // company logo — and the publisher's logo URL must not appear anywhere.
    expect(container.querySelectorAll("img")).toHaveLength(0);
    expect(container.querySelector('img[src="https://example.com/bandai-logo.png"]')).toBeNull();
  });

  it("collapses platforms and releases into Available Platforms below Game modes", () => {
    const { container } = renderSection(baseGame);
    const toggle = screen.getByRole("button", { name: "Available Platforms" });
    const gameModesLabel = screen.getByText("Game modes");

    // Below Game modes, not above it.
    expect(
      gameModesLabel.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    // Collapsed by default: the Collapse is in its exited state.
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(container.querySelector(".MuiCollapse-hidden")).not.toBeNull();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(container.querySelector(".MuiCollapse-hidden")).toBeNull();
    // Upstream's Platforms & release dates table: one row per platform, dates earliest
    // first, regions beside them. The Playstation 5 row has no dates in this fixture.
    expect(screen.getByText("Platforms & release dates")).toBeInTheDocument();
    const switchRow = screen.getByText("Nintendo Switch");
    const ps5Row = screen.getByText("Sony Playstation 5");
    expect(switchRow.compareDocumentPosition(ps5Row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const earlyDate = screen.getByText("Oct 01, 2024");
    const lateDate = screen.getByText("Oct 04, 2024");
    expect(earlyDate.compareDocumentPosition(lateDate) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByText("Worldwide")).toHaveLength(2);

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("renders no Available Platforms section without platforms or multiple releases", () => {
    renderSection({ ...baseGame, platforms: [], releaseDates: [] });

    expect(screen.queryByText("Available Platforms")).toBeNull();
  });

  it("still shows the section for a single release date when platforms exist", () => {
    renderSection({ ...baseGame, releaseDates: [baseGame.releaseDates[0]] });

    const toggle = screen.getByRole("button", { name: "Available Platforms" });
    fireEvent.click(toggle);
    expect(screen.getByText("Platforms & release dates")).toBeInTheDocument();
    expect(screen.getByText("Nintendo Switch")).toBeInTheDocument();
    expect(screen.getByText("Sony Playstation 5")).toBeInTheDocument();
    expect(screen.getByText("Oct 04, 2024")).toBeInTheDocument();
  });

  it("lists IGDB's other names, each with its label as a tooltip, and nothing when there are none", () => {
    const { unmount } = renderSection({
      ...baseGame,
      alternativeNames: [
        { name: "GTA 5", comment: "Acronym" },
        { name: "Grand Theft Auto 5", comment: null },
      ],
    });
    expect(screen.getByRole("heading", { name: "Also known as" })).toBeInTheDocument();
    expect(screen.getByText("GTA 5")).toHaveAttribute("title", "Acronym");
    expect(screen.getByText("Grand Theft Auto 5")).not.toHaveAttribute("title");
    unmount();

    renderSection({ ...baseGame, alternativeNames: [] });
    expect(screen.queryByRole("heading", { name: "Also known as" })).toBeNull();
  });

  it("shows IGDB's own 0-100 rating and the user's 0-10 rating as separate chips", () => {
    renderSection({ ...baseGame, igdbRating: 82, igdbRatingCount: 410, rating: 8 });

    expect(screen.getByText("IGDB Rating: 82/100")).toBeInTheDocument();
    expect(screen.getByText("Your rating: 8/10")).toBeInTheDocument();
  });

  it("shows the user rating on its own when IGDB has no rating", () => {
    renderSection({ ...baseGame, igdbRating: null, igdbRatingCount: null, rating: 8 });

    expect(screen.queryByText(/IGDB Rating:/)).toBeNull();
    expect(screen.getByText("Your rating: 8/10")).toBeInTheDocument();
  });

  it("shows the IGDB rating on its own when the game is unrated", () => {
    renderSection({ ...baseGame, igdbRating: 82, igdbRatingCount: 410, rating: null });

    expect(screen.getByText("IGDB Rating: 82/100")).toBeInTheDocument();
    expect(screen.queryByText(/Your rating:/)).toBeNull();
  });

  it("shows neither rating chip when IGDB has no rating and the game is unrated", () => {
    renderSection(baseGame);

    expect(screen.queryByText(/IGDB Rating:/)).toBeNull();
    expect(screen.queryByText(/Your rating:/)).toBeNull();
  });
});
