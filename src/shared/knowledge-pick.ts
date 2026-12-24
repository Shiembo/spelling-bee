import { comparePreference, seenCounts } from "./history.js";

export function choosePreference<T extends { id: string }>(
  ids: string[],
  roomUsed: string[],
  histories: string[][],
  random: () => number,
  pool: T[],
): T | null {
  if (!ids.length) return null;
  const seen = seenCounts(histories);
  const ranked = [...pool].sort((a, b) => comparePreference(a.id, b.id, seen, roomUsed));
  const best = ranked[0]!;
  const tied = ranked.filter((entry) => comparePreference(entry.id, best.id, seen, roomUsed) === 0);
  return tied[Math.floor(random() * tied.length)] ?? best;
}
