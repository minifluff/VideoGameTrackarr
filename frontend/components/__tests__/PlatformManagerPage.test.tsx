import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlatformResponse } from "../../api/types";
import PlatformManagerPage from "../PlatformManagerPage";

let platforms: PlatformResponse[] = [];
vi.mock("../../hooks/usePlatforms", () => ({
  usePlatforms: () => ({ data: platforms }),
  useCreatePlatform: () => ({ mutateAsync: vi.fn() }),
  useUpdatePlatform: () => ({ mutateAsync: vi.fn() }),
  useDeletePlatform: () => ({ mutateAsync: vi.fn() }),
  useMassMoveGames: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

function platform(id: number, name: string, gameCount: number): PlatformResponse {
  return {
    id,
    igdbId: null,
    name,
    slug: name.toLowerCase(),
    abbreviation: null,
    spineTemplateUrl: null,
    caseHeightMm: null,
    caseSpineMm: null,
    spineColor: null,
    spineIcon: null,
    spineIconUrl: null,
    gameCount,
  };
}

const hideEmptyKey = "vgt.pref.platformManager.hideEmpty";

function renderPage() {
  return render(<PlatformManagerPage />);
}

describe("PlatformManagerPage hide empty toggle", () => {
  beforeEach(() => {
    localStorage.clear();
    platforms = [
      platform(1, "Steam", 5),
      platform(2, "Epic", 0),
      platform(3, "GOG", 2),
    ];
  });

  it("hides empty platforms by default and counts only the visible rows", () => {
    renderPage();
    expect(screen.queryByText("Epic")).toBeNull();
    expect(screen.getByText("Steam")).toBeInTheDocument();
    expect(screen.getByText("GOG")).toBeInTheDocument();
    expect(screen.getByText("1–2 of 2")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Hide empty" })).toBeChecked();
  });

  it("shows empty platforms when the toggle is switched off", () => {
    renderPage();
    fireEvent.click(screen.getByRole("switch", { name: "Hide empty" }));
    expect(screen.getByText("Epic")).toBeInTheDocument();
    expect(screen.getByText("1–3 of 3")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Hide empty" })).not.toBeChecked();
  });

  it("persists the choice across visits", () => {
    const { unmount } = renderPage();
    fireEvent.click(screen.getByRole("switch", { name: "Hide empty" }));
    expect(localStorage.getItem(hideEmptyKey)).toBe("false");
    unmount();

    renderPage();
    expect(screen.getByText("Epic")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Hide empty" })).not.toBeChecked();

    fireEvent.click(screen.getByRole("switch", { name: "Hide empty" }));
    expect(localStorage.getItem(hideEmptyKey)).toBe("true");
    expect(screen.queryByText("Epic")).toBeNull();
  });

  it("shows empty platforms on first visit when a previous visit left the toggle off", () => {
    localStorage.setItem(hideEmptyKey, "false");
    renderPage();
    expect(screen.getByText("Epic")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Hide empty" })).not.toBeChecked();
  });
});
