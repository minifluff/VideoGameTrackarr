import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GameDetail } from "../../api/types";
import GameDetails from "../GameDetails";

// The page's data hooks all resolve to a plain standalone game; the section
// bodies are stubbed out so only the page's own conditional rendering is
// under test, and the appearance flags come from a mutable useAppearance mock.
const game = {
  id: 42,
  name: "Breath of the Wild",
  tags: [],
  category: "main_game",
  igdbId: 7346,
  createdAt: "2026-01-01T00:00:00Z",
  playStatus: null,
  parentGameId: null,
  autoDiscovered: false,
  platforms: [],
  hideFromPublic: false,
} as unknown as GameDetail;

vi.mock("../../hooks/useGames", () => ({
  useGame: () => ({ data: game, isError: false }),
  useAddons: () => ({ data: [] }),
}));
vi.mock("../../hooks/useLibrary", () => ({
  useLibraryItems: () => ({ data: [] }),
}));
vi.mock("../../hooks/usePlatforms", () => ({
  usePlatforms: () => ({ data: [] }),
}));
vi.mock("../../hooks/useRegions", () => ({
  useRegions: () => ({ data: [] }),
}));
vi.mock("../../hooks/useTags", () => ({
  useAttachTag: () => ({ mutateAsync: vi.fn() }),
  useDetachTag: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("../../hooks/useToysToLife", () => ({
  useToysToLifeGameSection: () => ({ data: undefined }),
  useToysToLifeWorksWith: () => ({ data: undefined }),
}));
vi.mock("../../hooks/useNotes", () => ({
  useNotes: () => ({ data: [] }),
  useCreateNote: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateNote: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteNote: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("../GameCoverCard", () => ({ default: () => <div>Cover card</div> }));
vi.mock("../GameOwnedOnSection", () => ({ default: () => <div>Owned on</div> }));
vi.mock("../GameActionButtons", () => ({ default: () => <div>Action buttons</div> }));
vi.mock("../GameAboutSection", () => ({ default: () => <div>About section</div> }));
vi.mock("../TagsSection", () => ({ default: () => <div>Tags section</div> }));
vi.mock("../GameLibrarySection", () => ({ default: () => <div>Library section</div> }));
vi.mock("../PlayersSection", () => ({ default: () => <div>Players section</div> }));
vi.mock("../GameAddonsSection", () => ({ default: () => <div>Addons section</div> }));
vi.mock("../GameProgressSection", () => ({ default: () => <div>Progress section</div> }));
vi.mock("../GuidesCheatsSection", () => ({ default: () => <div>Guides section</div> }));
vi.mock("../NotesSection", () => ({ default: () => <div>Notes section</div> }));

const appearanceFlags = {
  hideGameDetailsAbout: false,
  hideGameDetailsTags: false,
  hideGameDetailsLibrary: false,
  hideGameDetailsPlayers: false,
  hideGameDetailsAddons: false,
  hideGameDetailsProgress: false,
  hideGameDetailsGuides: false,
  hideGameDetailsNotes: false,
};
vi.mock("../../theme/AppearanceProvider", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../theme/AppearanceProvider")>();
  return {
    ...actual,
    useAppearance: () => ({
      ...appearanceFlags,
      setHideGameDetailsAbout: vi.fn(),
      setHideGameDetailsTags: vi.fn(),
      setHideGameDetailsLibrary: vi.fn(),
      setHideGameDetailsPlayers: vi.fn(),
      setHideGameDetailsAddons: vi.fn(),
      setHideGameDetailsProgress: vi.fn(),
      setHideGameDetailsGuides: vi.fn(),
      setHideGameDetailsNotes: vi.fn(),
    }),
  };
});

const SECTION_TEXTS = [
  "About section",
  "Tags section",
  "Library section",
  "Players section",
  "Addons section",
  "Progress section",
  "Guides section",
  "Notes section",
];

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/games/breath-of-the-wild"]}>
      <Routes>
        <Route path="/games/:identifier" element={<GameDetails />} />
      </Routes>
    </MemoryRouter>
  );
}

describe("GameDetails section visibility", () => {
  beforeEach(() => {
    for (const key of Object.keys(appearanceFlags) as (keyof typeof appearanceFlags)[]) {
      appearanceFlags[key] = false;
    }
  });

  it("shows every section by default", () => {
    renderPage();

    for (const text of SECTION_TEXTS) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
  });

  it("hides the About section when its flag is on, and nothing else", () => {
    appearanceFlags.hideGameDetailsAbout = true;
    renderPage();

    expect(screen.queryByText("About section")).not.toBeInTheDocument();
    for (const text of SECTION_TEXTS.filter((t) => t !== "About section")) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
  });

  it("hides several sections when several flags are on", () => {
    appearanceFlags.hideGameDetailsGuides = true;
    appearanceFlags.hideGameDetailsNotes = true;
    appearanceFlags.hideGameDetailsPlayers = true;
    renderPage();

    expect(screen.queryByText("Guides section")).not.toBeInTheDocument();
    expect(screen.queryByText("Notes section")).not.toBeInTheDocument();
    expect(screen.queryByText("Players section")).not.toBeInTheDocument();
    for (const text of ["About section", "Tags section", "Library section", "Addons section", "Progress section"]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
  });
});
