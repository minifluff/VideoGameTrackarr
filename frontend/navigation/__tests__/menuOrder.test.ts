import { describe, expect, it } from "vitest";
import { effectiveMenuOrder, orderNavGroups, type NavGroupLike } from "../menuOrder";

const DEFAULT_ORDER = [
  "/",
  "/games",
  "/hardware",
  "/toys-to-life",
  "/events",
  "/achievements",
  "/insights",
  "/settings",
];

const GROUPS: NavGroupLike[] = [
  { labelKey: "nav.groups.library", items: ["/", "/games", "/hardware", "/toys-to-life", "/events"] },
  { labelKey: "nav.groups.stats", items: ["/achievements", "/insights"] },
  { labelKey: "nav.groups.system", items: ["/settings"] },
];

describe("effectiveMenuOrder", () => {
  it("returns the default order when nothing is saved", () => {
    expect(effectiveMenuOrder([], DEFAULT_ORDER)).toEqual(DEFAULT_ORDER);
  });

  it("puts saved paths first and appends the missing ones in default order", () => {
    expect(effectiveMenuOrder(["/insights", "/games"], DEFAULT_ORDER)).toEqual([
      "/insights",
      "/games",
      "/",
      "/hardware",
      "/toys-to-life",
      "/events",
      "/achievements",
      "/settings",
    ]);
  });

  it("ignores unknown paths and duplicates in the saved order", () => {
    expect(effectiveMenuOrder(["/nowhere", "/events", "/events", "/games"], DEFAULT_ORDER)).toEqual(
      ["/events", "/games", "/", "/hardware", "/toys-to-life", "/achievements", "/insights", "/settings"]
    );
  });
});

describe("orderNavGroups", () => {
  it("returns the groups unchanged when nothing is saved", () => {
    expect(orderNavGroups(GROUPS, [])).toEqual(GROUPS);
  });

  it("orders groups by their earliest item and items within a group by rank", () => {
    const ordered = orderNavGroups(GROUPS, ["/settings", "/insights"]);
    expect(ordered.map((group) => group.labelKey)).toEqual([
      "nav.groups.system",
      "nav.groups.stats",
      "nav.groups.library",
    ]);
    // Insights was pulled ahead of Achievements inside the Stats group.
    expect(ordered[1].items).toEqual(["/insights", "/achievements"]);
    expect(ordered[2].items).toEqual(["/", "/games", "/hardware", "/toys-to-life", "/events"]);
  });

  it("reorders items inside a group without moving the group", () => {
    const ordered = orderNavGroups(GROUPS, ["/events"]);
    expect(ordered.map((group) => group.labelKey)).toEqual([
      "nav.groups.library",
      "nav.groups.stats",
      "nav.groups.system",
    ]);
    expect(ordered[0].items).toEqual(["/events", "/", "/games", "/hardware", "/toys-to-life"]);
  });
});
