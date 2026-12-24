export interface ScoreInput {
  correct: boolean;
  elapsedMs: number;
  answerMs: number;
  streakAfter: number;
  finalRound: boolean;
}

export interface ScoreBreakdown {
  base: number;
  speed: number;
  streak: number;
  total: number;
  doubled: boolean;
}

export function scoreAnswer(input: ScoreInput): ScoreBreakdown {
  if (!input.correct) {
    return { base: 0, speed: 0, streak: 0, total: 0, doubled: false };
  }
  const windowMs = Math.max(1, input.answerMs);
  const elapsed = Math.min(windowMs, Math.max(0, input.elapsedMs));
  const remaining = 1 - elapsed / windowMs;
  const base = 500;
  const speed = Math.round(500 * remaining);
  const streak = Math.min(250, Math.max(0, input.streakAfter - 1) * 50);
  const raw = base + speed + streak;
  const doubled = input.finalRound;
  return {
    base,
    speed,
    streak,
    total: doubled ? raw * 2 : raw,
    doubled,
  };
}

export function answerWindowMs(difficulty: "easy" | "medium" | "hard"): number {
  if (difficulty === "easy") return 30_000;
  if (difficulty === "hard") return 22_000;
  return 25_000;
}
