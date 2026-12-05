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

  it("lists every top-level destination in the default menu order, ends disabled", () => {
    renderSection();

    expect(screen.getByText("Menu order")).toBeInTheDocument();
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
    // No saved order yet, so there is nothing to reset.
    expect(screen.queryByRole("button", { name: "Reset menu order" })).not.toBeInTheDocument();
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
