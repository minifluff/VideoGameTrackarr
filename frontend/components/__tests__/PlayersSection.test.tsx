import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import PlayersSection from "../PlayersSection";

vi.mock("../../hooks/useTouchScreen", () => ({ useTouchScreen: () => false }));
const saveLocalPlayers = vi.fn();
vi.mock("../../hooks/useGames", () => ({
  useSetGameLocalPlayers: () => ({ mutateAsync: saveLocalPlayers, isPending: false }),
}));

const baseProps = {
  id: 7,
  localPlayers: 2,
  localPlayersOverride: null,
  localPlayersFallback: null,
  localPlayersFallbackSource: null as "pcgamingwiki" | "steam" | null,
  onlineMultiplayer: true,
  coop: true,
  timeToBeatMain: 7200,
};

describe("PlayersSection", () => {
  beforeEach(() => {
    saveLocalPlayers.mockClear();
  });

  it("shows IGDB's count, how it's played, and the main story time", () => {
    render(<PlayersSection {...baseProps} />);

    expect(screen.getByText("Players")).toBeInTheDocument();
    expect(screen.getByLabelText("Local players")).toBeInTheDocument();
    expect(screen.getByText("IGDB: up to 2 players.")).toBeInTheDocument();
    expect(screen.getByText("Online multiplayer")).toBeInTheDocument();
    expect(screen.getByText("Co-op")).toBeInTheDocument();
    expect(screen.getByText("Main story")).toBeInTheDocument();
    expect(screen.getByText("About 2 hours")).toBeInTheDocument();
  });

  it("says where a filled-in count came from when IGDB has none", () => {
    render(
      <PlayersSection
        {...baseProps}
        localPlayers={null}
        localPlayersFallback={4}
        localPlayersFallbackSource="pcgamingwiki"
      />
    );

    expect(
      screen.getByText("PCGamingWiki: up to 4 players (IGDB has no count).")
    ).toBeInTheDocument();
  });

  it("shows the looked-up count in the dropdown when nothing is set by hand", () => {
    render(<PlayersSection {...baseProps} />);

    expect(screen.getByRole("combobox", { name: "Local players" })).toHaveValue("Up to 2 players");
  });

  it("shows the fill job's count in the dropdown when IGDB has none", () => {
    render(
      <PlayersSection
        {...baseProps}
        localPlayers={null}
        localPlayersFallback={4}
        localPlayersFallbackSource="pcgamingwiki"
      />
    );

    expect(screen.getByRole("combobox", { name: "Local players" })).toHaveValue("Up to 4 players");
  });

  it("saves a picked count as the hand-set one", async () => {
    const user = userEvent.setup();
    render(<PlayersSection {...baseProps} />);

    await user.click(screen.getByRole("combobox", { name: "Local players" }));
    await user.click(await screen.findByRole("option", { name: "Up to 4 players" }));

    expect(saveLocalPlayers).toHaveBeenCalledWith(4);
  });

  it("picking the looked-up count clears the hand-set one", async () => {
    const user = userEvent.setup();
    render(<PlayersSection {...baseProps} localPlayersOverride={4} />);

    await user.click(screen.getByRole("combobox", { name: "Local players" }));
    await user.click(await screen.findByRole("option", { name: "Up to 2 players" }));

    expect(saveLocalPlayers).toHaveBeenCalledWith(null);
  });

  it("says no count is known anywhere when nothing has one", () => {
    render(<PlayersSection {...baseProps} localPlayers={null} timeToBeatMain={null} />);

    expect(
      screen.getByText("No player count on IGDB, PCGamingWiki or Steam: pick one to use it in the Players filter.")
    ).toBeInTheDocument();
    expect(screen.getByText("Not on IGDB")).toBeInTheDocument();
  });
});
