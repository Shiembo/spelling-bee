import { describe, expect, it } from "vitest";
import { answerWindowMs, scoreAnswer } from "../../src/shared/scoring";

describe("scoring", () => {
  it("gives nothing for a wrong answer", () => {
    expect(scoreAnswer({ correct: false, elapsedMs: 100, answerMs: 10000, streakAfter: 3, finalRound: false }).total).toBe(0);
  });

  it("awards more for a faster correct answer", () => {
    const fast = scoreAnswer({ correct: true, elapsedMs: 1000, answerMs: 10000, streakAfter: 1, finalRound: false });
    const slow = scoreAnswer({ correct: true, elapsedMs: 9000, answerMs: 10000, streakAfter: 1, finalRound: false });
    expect(fast.total).toBeGreaterThan(slow.total);
    expect(fast.base).toBe(500);
  });

  it("adds a streak bonus and doubles the final round", () => {
    const plain = scoreAnswer({ correct: true, elapsedMs: 0, answerMs: 10000, streakAfter: 1, finalRound: false });
    const streak = scoreAnswer({ correct: true, elapsedMs: 0, answerMs: 10000, streakAfter: 4, finalRound: false });
    const finale = scoreAnswer({ correct: true, elapsedMs: 0, answerMs: 10000, streakAfter: 1, finalRound: true });
    expect(streak.streak).toBe(150);
    expect(streak.total).toBe(plain.total + 150);
    expect(finale.total).toBe(plain.total * 2);
    expect(finale.doubled).toBe(true);
  });

  it("uses longer windows for easier words", () => {
    expect(answerWindowMs("easy")).toBeGreaterThan(answerWindowMs("hard"));
  });
});
