export const WORD_HISTORY_CAP = 600;
export const MATHS_HISTORY_CAP = 400;
export const HISTORY_ID_MAX = 64;
export const HISTORY_MESSAGE_MAX = 24_000;

export interface PlayHistory {
  words: string[];
  maths: string[];
  knowledge: string[];
}

const MATHS_ID = /^[\p{L}\p{N}?+\-−×÷=²³()£:%.,' /]+$/u;

export function emptyHistory(): PlayHistory {
  return { words: [], maths: [], knowledge: [] };
}

function cleanIdList(value: unknown, cap: number, known: Set<string> | null, maths: boolean): string[] | null {
  if (value == null) return [];
  if (!Array.isArray(value)) return null;
  if (value.length > cap * 2) return null;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") return null;
    const id = item.trim();
    if (!id || id.length > HISTORY_ID_MAX) return null;
    if (maths) {
      if (!MATHS_ID.test(id)) return null;
    } else if (known && !known.has(id)) {
      continue;
    }
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out.slice(-cap);
}

/** Returns null when the payload is malformed. Missing history is an empty list. */
export function cleanHistory(raw: unknown, knownWordIds: Set<string>): PlayHistory | null {
  if (raw == null) return emptyHistory();
  if (typeof raw !== "object" || Array.isArray(raw)) return null;
  const input = raw as { words?: unknown; maths?: unknown };
  const words = cleanIdList(input.words, WORD_HISTORY_CAP, knownWordIds, false);
  const maths = cleanIdList(input.maths, MATHS_HISTORY_CAP, null, true);
  const knowledge = cleanIdList((input as { knowledge?: unknown }).knowledge, MATHS_HISTORY_CAP, null, false);
  if (!words || !maths || !knowledge) return null;
  return { words, maths, knowledge };
}

export function rememberId(list: string[], id: string, cap: number): string[] {
  const next = list.filter((item) => item !== id);
  next.push(id);
  return next.slice(-cap);
}

export function seenCounts(histories: string[][]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const history of histories) {
    const unique = new Set(history);
    for (const id of unique) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

export function recencyIndex(order: string[], id: string): number {
  return order.lastIndexOf(id);
}

/** Lower is better: nobody seen, then fewest players, then heard longest ago. */
export function preferenceRank(id: string, seen: Map<string, number>, roomOrder: string[]): [number, number] {
  return [seen.get(id) ?? 0, recencyIndex(roomOrder, id)];
}

export function comparePreference(a: string, b: string, seen: Map<string, number>, roomOrder: string[]): number {
  const left = preferenceRank(a, seen, roomOrder);
  const right = preferenceRank(b, seen, roomOrder);
  return left[0] - right[0] || left[1] - right[1];
}
