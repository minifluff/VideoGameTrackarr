import { describe, expect, it } from "vitest";
import { nextGameSort, parseGameSortParam } from "../gameSortOptions";

describe("nextGameSort", () => {
  it("flips the direction when the same field is picked again", () => {
    expect(nextGameSort("name_asc", "name")).toBe("name_desc");
    expect(nextGameSort("name_desc", "name")).toBe("name_asc");
    expect(nextGameSort("rating_desc", "rating")).toBe("rating_asc");
  });

  it("starts a new field in its default direction", () => {
    expect(nextGameSort("name_asc", "release_date")).toBe("release_date_asc");
    expect(nextGameSort("name_asc", "rating")).toBe("rating_desc");
    expect(nextGameSort("name_asc", "date_added")).toBe("date_added_desc");
  });
});

describe("parseGameSortParam", () => {
  it("accepts every field in both directions", () => {
    expect(parseGameSortParam("date_added_desc")).toBe("date_added_desc");
    expect(parseGameSortParam("date_added_asc")).toBe("date_added_asc");
    expect(parseGameSortParam("name_asc")).toBe("name_asc");
    expect(parseGameSortParam("play_status_desc")).toBe("play_status_desc");
  });

  it("rejects unknown fields, directions, and missing values", () => {
    expect(parseGameSortParam("bogus_desc")).toBeNull();
    expect(parseGameSortParam("date_added_sideways")).toBeNull();
    expect(parseGameSortParam("date_added")).toBeNull();
    expect(parseGameSortParam("")).toBeNull();
    expect(parseGameSortParam(null)).toBeNull();
  });
});
