import { fireEvent, render, screen } from "@testing-library/react";
import { ThemeProvider } from "@mui/material/styles";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createM3Theme } from "../../theme/createM3Theme";
import { AppearanceProvider } from "../../theme/AppearanceProvider";
import AppearanceSection from "../AppearanceSection";

// The real AppearanceProvider, so toggles and the menu order read and write
// their localStorage values the way the app does (the server sync fails in
// jsdom and the local values stand, as in Sidebar.test.tsx).
const theme = createM3Theme("light", "normal");

function renderSection() {
  render(
    <AppearanceProvider>
      <ThemeProvider theme={theme}>
        <AppearanceSection />
      </ThemeProvider>
    </AppearanceProvider>
  );
}

function moveUpButtonNames(): (string | null)[] {
  return screen
    .getAllByRole("button", { name: /^Move .+ up$/ })
    .map((button) => button.getAttribute("aria-label"));
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  localStorage.clear();
});

describe("AppearanceSection", () => {
  it("shows the Hide Toys to Life menu toggle and saves it when flipped", () => {
    renderSection();

    const toggle = screen.getByLabelText("Hide Toys to Life menu");
    expect(toggle).not.toBeChecked();

    fireEvent.click(toggle);
    expect(localStorage.getItem("vgt.hideToysToLifeMenu")).toBe("true");
  });

  it("lists each destination once in the unified Navigation list, in the default order", () => {
    renderSection();

    expect(screen.getByText("Navigation")).toBeInTheDocument();
    // The old separate "Menu order" list is gone — one list carries both controls.
    expect(screen.queryByText("Menu order")).not.toBeInTheDocument();
    expect(moveUpButtonNames()).toEqual([
      "Move Dashboard up",
      "Move Games up",
      "Move Hardware up",
      "Move Toys to Life up",
      "Move Events up",
      "Move Achievements up",
      "Move Insights up",
      "Move Settings up",
    ]);
    expect(screen.getByRole("button", { name: "Move Dashboard up" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Move Settings down" })).toBeDisabled();
    // Rows show the plain destination names.
    expect(screen.getByText("Toys to Life")).toBeInTheDocument();
    // One switch per hideable destination plus the two bottom links;
    // Settings has reorder buttons but no switch.
    expect(screen.getAllByRole("switch")).toHaveLength(9);
    expect(screen.queryByLabelText("Hide Settings menu")).not.toBeInTheDocument();
    // The helper note appears once, under the list.
    expect(
      screen.getAllByText(
        "Removes from the main menu (drawer, side rail, and bottom bar). Its pages stay reachable by direct link."
      )
    ).toHaveLength(1);
    // No saved order yet, so there is nothing to reset.
    expect(screen.queryByRole("button", { name: "Reset menu order" })).not.toBeInTheDocument();
  });

  it("keeps the Display Mode and Public Game Collection toggles after the list", () => {
    renderSection();

    expect(screen.getByLabelText("Hide Display Mode menu")).toBeInTheDocument();
    expect(screen.getByLabelText("Hide Public Game Collection menu")).toBeInTheDocument();
  });

  it("keeps a hidden destination in the editor so it can be unhidden or moved", () => {
    localStorage.setItem("vgt.hideToysToLifeMenu", "true");
    renderSection();

    expect(screen.getByLabelText("Hide Toys to Life menu")).toBeChecked();
    expect(screen.getByRole("button", { name: "Move Toys to Life up" })).toBeInTheDocument();
  });

  it("moving an item saves the full new order and re-renders in it", () => {
    renderSection();

    fireEvent.click(screen.getByRole("button", { name: "Move Games down" }));

    expect(JSON.parse(localStorage.getItem("vgt.menuOrder") ?? "[]")).toEqual([
      "/",
      "/hardware",
      "/games",
      "/toys-to-life",
      "/events",
      "/achievements",
      "/insights",
      "/settings",
    ]);
    expect(moveUpButtonNames()).toEqual([
      "Move Dashboard up",
      "Move Hardware up",
      "Move Games up",
      "Move Toys to Life up",
      "Move Events up",
      "Move Achievements up",
      "Move Insights up",
      "Move Settings up",
    ]);
  });

  it("reset clears the saved menu order", () => {
    localStorage.setItem("vgt.menuOrder", JSON.stringify(["/settings", "/"]));
    renderSection();

    expect(moveUpButtonNames()[0]).toBe("Move Settings up");

    fireEvent.click(screen.getByRole("button", { name: "Reset menu order" }));

    expect(localStorage.getItem("vgt.menuOrder")).toBe("[]");
    expect(moveUpButtonNames()[0]).toBe("Move Dashboard up");
  });
});
