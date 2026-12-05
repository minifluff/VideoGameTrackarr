// Pure helpers for the user-saved top-level menu order (Settings → Appearance).
// The saved list names destination paths in the user's preferred order; the
// effective order is that list first (known paths only, duplicates dropped),
// then any known paths it doesn't mention, in their default order. An empty
// saved list therefore renders exactly the default menu.

export interface NavGroupLike {
  labelKey: string;
  items: string[];
}

export function effectiveMenuOrder(savedOrder: string[], defaultOrder: string[]): string[] {
  const known = new Set(defaultOrder);
  const seen = new Set<string>();
  const ordered: string[] = [];
  for (const path of savedOrder) {
    if (known.has(path) && !seen.has(path)) {
      seen.add(path);
      ordered.push(path);
    }
  }
  for (const path of defaultOrder) {
    if (!seen.has(path)) {
      ordered.push(path);
    }
  }
  return ordered;
}

// Reorders nav groups for display: items inside a group follow the effective
// order, and groups themselves are ordered by their earliest item's rank —
// so moving one destination can pull its whole group up or down with it.
export function orderNavGroups<T extends NavGroupLike>(groups: T[], savedOrder: string[]): T[] {
  const defaultOrder = groups.flatMap((group) => group.items);
  const effective = effectiveMenuOrder(savedOrder, defaultOrder);
  const rank = new Map(effective.map((path, index) => [path, index]));
  const rankOf = (path: string) => rank.get(path) ?? Number.MAX_SAFE_INTEGER;
  const groupRank = (group: T) =>
    group.items.length > 0 ? Math.min(...group.items.map(rankOf)) : Number.MAX_SAFE_INTEGER;
  return groups
    .map((group) => ({
      ...group,
      items: [...group.items].sort((a, b) => rankOf(a) - rankOf(b)),
    }))
    .sort((a, b) => groupRank(a) - groupRank(b));
}
