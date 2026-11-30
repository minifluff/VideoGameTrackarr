// Helpers for hidden games — hidden means hide_from_public (the Hide
// checkbox on a game's page). "Show Hidden" is deliberately NOT persisted:
// it starts off on every visit, so a checked box never follows the user
// around (changed Nov 30, 2026 at Matthew's request). A value left in
// localStorage under the old vgt.showHiddenGames key is ignored.

// A collection/series is all-hidden when every counted (owned) game in it is
// hidden — a zero-game entry is never all-hidden, so it stays visible.
export function isAllHiddenCatalogRef(entry: { gameCount: number; hiddenGameCount: number }): boolean {
  return entry.gameCount > 0 && entry.hiddenGameCount >= entry.gameCount;
}

// A platform card is all-hidden when every game with a copy on it (owned or
// wishlisted) is hidden.
export function isAllHiddenPlatform(entry: {
  ownedCount: number;
  wishlistedCount: number;
  hiddenGameCount: number;
}): boolean {
  const total = entry.ownedCount + entry.wishlistedCount;
  return total > 0 && entry.hiddenGameCount >= total;
}
