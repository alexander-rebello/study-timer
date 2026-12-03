import type { LeaderboardEntry } from '../shared/api.ts';

/** Fits a ranking into `limit` rows, always keeping the viewer's own row visible. */
export function visibleEntries(
  entries: readonly LeaderboardEntry[],
  limit: number,
): LeaderboardEntry[] {
  const rows = Math.max(1, limit);
  if (entries.length <= rows) return [...entries];
  const you = entries.find((e) => e.isYou);
  const top = entries.slice(0, rows);
  if (!you || top.includes(you)) return top;
  return [...entries.slice(0, rows - 1), you];
}
