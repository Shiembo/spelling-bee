export function normalizeAnswer(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

export function answersMatch(attempt: string, word: string, accept: string[] = []): boolean {
  const given = normalizeAnswer(attempt);
  if (!given) return false;
  if (given === normalizeAnswer(word)) return true;
  return accept.some((variant) => given === normalizeAnswer(variant));
}

export type LetterMark = "ok" | "bad" | "extra" | "missing";

export interface MarkedLetter {
  char: string;
  mark: LetterMark;
}

export function acceptedSpellings(word: string, accept: string[] = []): string[] {
  const seen = new Set<string>();
  const forms: string[] = [];
  for (const form of [word, ...accept]) {
    const key = normalizeAnswer(form);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    forms.push(form);
  }
  return forms;
}

export function spellingLine(word: string, accept: string[] = []): string {
  const forms = acceptedSpellings(word, accept);
  if (forms.length < 2) return forms[0] ?? word;
  return `${forms[0]}, also ${forms.slice(1).join(", ")}`;
}

function closestSpelling(attempt: string, word: string, accept: string[]): string {
  const forms = acceptedSpellings(word, accept);
  let best = forms[0] ?? word;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const form of forms) {
    const distance = editDistance(attempt, form);
    if (distance < bestDistance) {
      best = form;
      bestDistance = distance;
    }
  }
  return best;
}

/** Align an attempt to the spelling it was aiming at, so wrong letters are obvious. */
export function markAttempt(attempt: string, word: string, accept: string[] = []): MarkedLetter[] {
  const given = attempt.trim();
  if (answersMatch(given, word, accept)) {
    return [...given].map((char) => ({ char, mark: "ok" as const }));
  }
  const target = closestSpelling(given, word, accept);
  const rows = given.length + 1;
  const cols = target.length + 1;
  const dp: number[][] = Array.from({ length: rows }, () => Array(cols).fill(0));
  for (let i = 0; i < rows; i++) dp[i]![0] = i;
  for (let j = 0; j < cols; j++) dp[0]![j] = j;
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = given[i - 1]!.toLowerCase() === target[j - 1]!.toLowerCase() ? 0 : 1;
      dp[i]![j] = Math.min(
        dp[i - 1]![j]! + 1,
        dp[i]![j - 1]! + 1,
        dp[i - 1]![j - 1]! + cost,
      );
    }
  }

  const marks: MarkedLetter[] = [];
  let i = given.length;
  let j = target.length;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0) {
      const cost = given[i - 1]!.toLowerCase() === target[j - 1]!.toLowerCase() ? 0 : 1;
      if (dp[i]![j] === dp[i - 1]![j - 1]! + cost) {
        marks.push({ char: given[i - 1]!, mark: cost === 0 ? "ok" : "bad" });
        i--;
        j--;
        continue;
      }
    }
    if (i > 0 && dp[i]![j] === dp[i - 1]![j]! + 1) {
      marks.push({ char: given[i - 1]!, mark: "extra" });
      i--;
      continue;
    }
    marks.push({ char: target[j - 1]!, mark: "missing" });
    j--;
  }
  return marks.reverse();
}

export function editDistance(a: string, b: string): number {
  const left = normalizeAnswer(a);
  const right = normalizeAnswer(b);
  const rows = left.length + 1;
  const cols = right.length + 1;
  const dp: number[][] = Array.from({ length: rows }, () => Array(cols).fill(0));
  for (let i = 0; i < rows; i++) dp[i]![0] = i;
  for (let j = 0; j < cols; j++) dp[0]![j] = j;
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      dp[i]![j] = Math.min(dp[i - 1]![j]! + 1, dp[i]![j - 1]! + 1, dp[i - 1]![j - 1]! + cost);
    }
  }
  return dp[left.length]![right.length]!;
}
