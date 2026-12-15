import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ThemeProvider } from "@mui/material/styles";
import { MemoryRouter } from "react-router-dom";
import { toast } from "react-toastify";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  EpicEntry,
  GogEntry,
  GogWishlistEntry,
  SteamEntry,
  SteamWishlistEntry,
} from "../../api/integrations";
import type { GameDetail } from "../../api/types";
import { createM3Theme } from "../../theme/createM3Theme";
import RelinkEpicEntryDialog from "../RelinkEpicEntryDialog";
import RelinkGogEntryDialog from "../RelinkGogEntryDialog";
import RelinkSteamEntryDialog, { type RelinkTarget } from "../RelinkSteamEntryDialog";

vi.mock("react-toastify", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), dismiss: vi.fn() },
}));

// No debounce in tests — the dialog gates its search on the debounced query.
vi.mock("../../hooks/useDebouncedValue", () => ({
  useDebouncedValue: (value: string) => value,
}));

let searchResults: { id: number; name: string }[] = [];
vi.mock("../../hooks/useGames", () => ({
  useGames: () => ({ data: searchResults, isFetching: false }),
}));

const relinkGog = vi.fn();
const relinkGogWishlist = vi.fn();
const relinkSteam = vi.fn();
const relinkSteamWishlist = vi.fn();
const relinkEpic = vi.fn();
const idleRelink = (fn: (...args: never[]) => unknown) => ({
  mutateAsync: fn,
  isPending: false,
});
vi.mock("../../hooks/useIntegrations", () => ({
  useRelinkGogEntry: () => idleRelink(relinkGog),
  useRelinkGogWishlistEntry: () => idleRelink(relinkGogWishlist),
  useRelinkSteamEntry: () => idleRelink(relinkSteam),
  useRelinkSteamWishlistEntry: () => idleRelink(relinkSteamWishlist),
  useRelinkEpicEntry: () => idleRelink(relinkEpic),
}));

// The real ManualGameForm is a full page form (cover upload, media fields, IGDB
// suggestions) — too heavy to mount for the dialog's wiring. The stub stands in for
// it: it shows the prefilled name and cover and hands a created game back via
// onCreated, which is exactly the contract the dialog relies on.
vi.mock("../ManualGameForm", () => ({
  default: ({
    initialValues,
    onCreated,
  }: {
    initialValues?: { name?: string; coverUrl?: string };
    onCreated?: (game: GameDetail) => void;
  }) => (
    <div>
      <div>Manual form: {initialValues?.name}</div>
      <div>Manual cover: {initialValues?.coverUrl ?? "none"}</div>
      <button
        type="button"
        onClick={() => onCreated?.({ id: 77, name: initialValues?.name ?? "" } as GameDetail)}
      >
        Create stub game
      </button>
    </div>
  ),
}));

// The search results grid is not under test here — a plain button per result is
// enough to exercise the dialog's pick path.
vi.mock("../GameCard", () => ({
  default: ({
    game,
    contextFunction,
    actionLabel,
  }: {
    game: { id: number; name: string };
    contextFunction?: () => void;
    actionLabel?: string;
  }) => (
    <button type="button" onClick={contextFunction}>
      {actionLabel}: {game.name}
    </button>
  ),
}));

const theme = createM3Theme("light", "normal");

function renderWithTheme(element: React.ReactElement) {
  return render(
    <ThemeProvider theme={theme}>
      <MemoryRouter>{element}</MemoryRouter>
    </ThemeProvider>
  );
}

// The clipped-label regression: the shrunk floating label overhangs the input's top
// border by ~9px, and MUI zeroes DialogContent's top padding after a DialogTitle —
// so the label only survives `overflow: hidden` if the field carries top margin.
// jsdom applies the emotion stylesheet, so the computed margin is observable.
function expectSearchFieldHasTopRoom(label: string) {
  const input = screen.getByLabelText(label);
  expect(input).toBeVisible();
  const formControl = input.closest(".MuiFormControl-root") as HTMLElement;
  expect(formControl).not.toBeNull();
  const marginTop = window.getComputedStyle(formControl).marginTop;
  expect(Number.parseFloat(marginTop)).toBeGreaterThanOrEqual(9);
}

function gogEntry(productId: number, name: string): GogEntry {
  return {
    gogProductId: productId,
    gogName: name,
    status: "new",
    gameId: productId,
    gameName: name,
    gameSlug: null,
    gameCoverUrl: null,
    parentGameId: null,
  };
}

function gogWishlistEntry(productId: number, name: string): GogWishlistEntry {
  return {
    gogProductId: productId,
    gogName: name,
    status: "new",
    gameId: productId,
    gameName: name,
    gameSlug: null,
    gameCoverUrl: null,
    parentGameId: null,
  };
}

function steamEntry(appId: number, name: string): SteamEntry {
  return {
    steamAppId: appId,
    steamName: name,
    steamPlaytimeMinutes: 0,
    steamLastPlayedAt: null,
    status: "new",
    gameId: appId,
    gameName: name,
    gameSlug: null,
    gameCoverUrl: null,
    vgtPlaytimeMinutes: null,
    parentGameId: null,
  };
}

function steamWishlistEntry(appId: number, name: string): SteamWishlistEntry {
  return {
    steamAppId: appId,
    steamName: name,
    wishlistAddedAt: null,
    status: "new",
    gameId: appId,
    gameName: name,
    gameSlug: null,
    gameCoverUrl: null,
    parentGameId: null,
  };
}

function epicEntry(id: string, name: string, cover: string | null = null): EpicEntry {
  return {
    epicCatalogItemId: id,
    epicName: name,
    status: "new",
    gameId: 1,
    gameName: name,
    gameSlug: null,
    gameCoverUrl: null,
    epicCoverUrl: cover,
    platformName: null,
  };
}

describe("Relink entry dialogs", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    searchResults = [];
    relinkGog.mockResolvedValue({});
    relinkGogWishlist.mockResolvedValue({});
    relinkSteam.mockResolvedValue({});
    relinkSteamWishlist.mockResolvedValue({});
    relinkEpic.mockResolvedValue({});
  });

  describe("RelinkGogEntryDialog", () => {
    const target = { source: "owned" as const, entry: gogEntry(42, "Hollow Knight") };

    it("prefills the search from the entry name with the label visible and room above the field", async () => {
      renderWithTheme(<RelinkGogEntryDialog target={target} onClose={() => undefined} />);

      await screen.findByRole("dialog");
      expect(screen.getByLabelText("Search your library")).toHaveValue("Hollow Knight");
      expectSearchFieldHasTopRoom("Search your library");
    });

    it("creates a new game prefilled with the entry name and relinks the entry to it", async () => {
      const onClose = vi.fn();
      renderWithTheme(<RelinkGogEntryDialog target={target} onClose={onClose} />);

      await screen.findByRole("dialog");
      fireEvent.click(screen.getByRole("button", { name: "Create a new game" }));

      expect(screen.getByText("Manual form: Hollow Knight")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Create stub game" }));

      await waitFor(() =>
        expect(relinkGog).toHaveBeenCalledWith({ gogProductId: 42, gameId: 77 })
      );
      expect(toast.success).toHaveBeenCalledWith("Linked to the new game.", expect.anything());
      expect(onClose).toHaveBeenCalled();
    });

    it("goes back to search from the create form", async () => {
      renderWithTheme(<RelinkGogEntryDialog target={target} onClose={() => undefined} />);

      await screen.findByRole("dialog");
      fireEvent.click(screen.getByRole("button", { name: "Create a new game" }));
      expect(screen.getByText("Manual form: Hollow Knight")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Back" }));
      expect(screen.getByLabelText("Search your library")).toBeInTheDocument();
      expect(screen.queryByText("Manual form: Hollow Knight")).not.toBeInTheDocument();
    });

    it("still relinks when picking an existing game", async () => {
      searchResults = [{ id: 5, name: "Hollow Knight" }];
      const onClose = vi.fn();
      renderWithTheme(<RelinkGogEntryDialog target={target} onClose={onClose} />);

      await screen.findByRole("dialog");
      fireEvent.click(screen.getByRole("button", { name: "Link: Hollow Knight" }));

      await waitFor(() =>
        expect(relinkGog).toHaveBeenCalledWith({ gogProductId: 42, gameId: 5 })
      );
      expect(toast.success).toHaveBeenCalledWith("Linked to the new game.", expect.anything());
      expect(onClose).toHaveBeenCalled();
    });

    it("relinks a wishlist entry through the wishlist mutation, not the owned one", async () => {
      const wishlistTarget = {
        source: "wishlist" as const,
        entry: gogWishlistEntry(43, "Hollow Knight 2"),
      };
      searchResults = [{ id: 5, name: "Hollow Knight 2" }];
      const onClose = vi.fn();
      renderWithTheme(<RelinkGogEntryDialog target={wishlistTarget} onClose={onClose} />);

      await screen.findByRole("dialog");
      fireEvent.click(screen.getByRole("button", { name: "Link: Hollow Knight 2" }));

      await waitFor(() =>
        expect(relinkGogWishlist).toHaveBeenCalledWith({ gogProductId: 43, gameId: 5 })
      );
      expect(relinkGog).not.toHaveBeenCalled();
      expect(toast.success).toHaveBeenCalledWith("Linked to the new game.", expect.anything());
      expect(onClose).toHaveBeenCalled();
    });
  });

  describe("RelinkSteamEntryDialog", () => {
    it("creates a new game and relinks an owned entry to it", async () => {
      const target: RelinkTarget = { source: "owned", entry: steamEntry(440, "Team Fortress 2") };
      const onClose = vi.fn();
      renderWithTheme(<RelinkSteamEntryDialog target={target} onClose={onClose} />);

      await screen.findByRole("dialog");
      expect(screen.getByLabelText("Search your library")).toHaveValue("Team Fortress 2");
      expectSearchFieldHasTopRoom("Search your library");

      fireEvent.click(screen.getByRole("button", { name: "Create a new game" }));
      expect(screen.getByText("Manual form: Team Fortress 2")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Create stub game" }));

      await waitFor(() =>
        expect(relinkSteam).toHaveBeenCalledWith({ steamAppId: 440, gameId: 77 })
      );
      expect(relinkSteamWishlist).not.toHaveBeenCalled();
      expect(toast.success).toHaveBeenCalledWith("Linked to the new game.", expect.anything());
      expect(onClose).toHaveBeenCalled();
    });

    it("creates a new game and relinks a wishlist entry through the wishlist mutation", async () => {
      const target: RelinkTarget = {
        source: "wishlist",
        entry: steamWishlistEntry(440, "Team Fortress 2"),
      };
      renderWithTheme(<RelinkSteamEntryDialog target={target} onClose={() => undefined} />);

      await screen.findByRole("dialog");
      fireEvent.click(screen.getByRole("button", { name: "Create a new game" }));
      fireEvent.click(screen.getByRole("button", { name: "Create stub game" }));

      await waitFor(() =>
        expect(relinkSteamWishlist).toHaveBeenCalledWith({ steamAppId: 440, gameId: 77 })
      );
      expect(relinkSteam).not.toHaveBeenCalled();
    });
  });

  describe("RelinkEpicEntryDialog", () => {
    it("creates a new game prefilled with the entry name and relinks the entry to it", async () => {
      const onClose = vi.fn();
      renderWithTheme(
        <RelinkEpicEntryDialog target={epicEntry("abc123", "Control")} onClose={onClose} />
      );

      await screen.findByRole("dialog");
      expect(screen.getByLabelText("Search your library")).toHaveValue("Control");
      expectSearchFieldHasTopRoom("Search your library");

      fireEvent.click(screen.getByRole("button", { name: "Create a new game" }));
      expect(screen.getByText("Manual form: Control")).toBeInTheDocument();
      // No image was pulled for this entry, so the form starts without a cover.
      expect(screen.getByText("Manual cover: none")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Create stub game" }));

      await waitFor(() =>
        expect(relinkEpic).toHaveBeenCalledWith({ epicCatalogItemId: "abc123", gameId: 77 })
      );
      expect(toast.success).toHaveBeenCalledWith("Linked to the new game.", expect.anything());
      expect(onClose).toHaveBeenCalled();
    });

    it("prefills the create form with the cover image the import pulled for the entry", async () => {
      const onClose = vi.fn();
      renderWithTheme(
        <RelinkEpicEntryDialog
          target={epicEntry("abc123", "Control", "https://cdn.epic.test/control-box.jpg")}
          onClose={onClose}
        />
      );

      await screen.findByRole("dialog");
      fireEvent.click(screen.getByRole("button", { name: "Create a new game" }));

      expect(screen.getByText("Manual form: Control")).toBeInTheDocument();
      expect(
        screen.getByText("Manual cover: https://cdn.epic.test/control-box.jpg")
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Create stub game" }));

      await waitFor(() =>
        expect(relinkEpic).toHaveBeenCalledWith({ epicCatalogItemId: "abc123", gameId: 77 })
      );
      expect(onClose).toHaveBeenCalled();
    });
  });
});
