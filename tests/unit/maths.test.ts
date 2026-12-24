import { describe, expect, it } from "vitest";
import { generateMathsQuestion, parseMathsAnswer, scoreMathsAnswer, type MathsTopic } from "../../src/shared/maths";
import { beginMathRound, mathsRevealPayload, revealMathRound, submitMathAnswer } from "../../src/shared/maths-engine";
import { addPlayer, createRoom, makePlayer, tickRoom } from "../../src/shared/engine";
import { evaluatePrompt, workingEndsWith } from "./bodmas-eval";

const topics: MathsTopic[] = ["bodmas", "mixed", "addsub", "tables", "division"];
const difficulties = ["easy", "medium", "hard"] as const;

function seeded(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

describe("maths generator", () => {
  it("makes thousands of whole-number questions per level that a separate evaluator agrees with", () => {
    for (const difficulty of difficulties) {
      for (const topic of topics) {
        const random = seeded(difficulty.length * 100 + topic.length * 17 + 9);
        const used: string[] = [];
        let lastShape: string | null = null;
        const shapes = new Set<string>();
        for (let index = 0; index < 2000; index++) {
          const question = generateMathsQuestion(difficulty, topic, used, lastShape, random);
          expect(question, `${difficulty}/${topic} #${index}`).toBeTruthy();
          const checked = evaluatePrompt(question!.prompt);
          expect(checked, question!.prompt).toBe(question!.answer);
          expect(Number.isInteger(question!.answer) && question!.answer >= 0).toBe(true);
          expect(workingEndsWith(question!.working, question!.answer)).toBe(true);
          expect(question!.prompt).not.toMatch(/answer/i);
          used.push(question!.id);
          lastShape = question!.shape;
          shapes.add(question!.shape);
          if (used.length > 12) used.shift();
        }
        if (topic === "bodmas" || topic === "mixed") expect(shapes.size).toBeGreaterThan(1);
      }
    }
  });

  it("does not repeat a question inside one game", () => {
    const used: string[] = [];
    let lastShape: string | null = null;
    const random = seeded(42);
    for (let index = 0; index < 12; index++) {
      const question = generateMathsQuestion("easy", "bodmas", used, lastShape, random)!;
      expect(used.includes(question.id)).toBe(false);
      used.push(question.id);
      lastShape = question.shape;
    }
  });

  it("uses BODMAS display symbols and varies shape from round to round", () => {
    const random = seeded(7);
    let lastShape: string | null = null;
    const prompts: string[] = [];
    for (let index = 0; index < 16; index++) {
      const question = generateMathsQuestion("hard", "bodmas", prompts, lastShape, random)!;
      expect(question.prompt).toMatch(/[×÷−²()]/);
      if (lastShape) expect(question.shape).not.toBe(lastShape);
      prompts.push(question.prompt);
      lastShape = question.shape;
    }
  });
});

describe("maths scoring and room flow", () => {
  const timings = {
    countdownMs: 100,
    listenPadMs: 50,
    revealMs: 100,
    leaderboardMs: 100,
    preloadMs: 20,
    readyGraceMs: 500,
    submitGraceMs: 20,
    disconnectGraceMs: 50,
    finaleMs: 400,
  };

  it("scores faster correct answers higher and gives nothing for a miss", () => {
    const fast = scoreMathsAnswer({ correct: true, elapsedMs: 400, answerMs: 10_000, streakAfter: 1, finalRound: false });
    const slow = scoreMathsAnswer({ correct: true, elapsedMs: 8000, answerMs: 10_000, streakAfter: 1, finalRound: false });
    const miss = scoreMathsAnswer({ correct: false, elapsedMs: 100, answerMs: 10_000, streakAfter: 1, finalRound: false });
    const finale = scoreMathsAnswer({ correct: true, elapsedMs: 400, answerMs: 10_000, streakAfter: 1, finalRound: true });
    expect(fast.total).toBeGreaterThan(slow.total);
    expect(miss.total).toBe(0);
    expect(finale.total).toBe(fast.total * 2);
  });

  it("gives the same points when two correct answers share a time", () => {
    const a = scoreMathsAnswer({ correct: true, elapsedMs: 1800, answerMs: 16_000, streakAfter: 1, finalRound: false });
    const b = scoreMathsAnswer({ correct: true, elapsedMs: 1800, answerMs: 16_000, streakAfter: 1, finalRound: false });
    expect(a.total).toBe(b.total);
  });

  it("opens the question at once and hides the answer until reveal", () => {
    const now = 1000;
    const host = makePlayer("p1", "Ada", "t1", now);
    const room = createRoom("MATHS", host, {
      difficulty: "easy",
      category: "all",
      rounds: 3,
      speakerMode: "everyone",
      speakerId: null,
      teamMode: false,
      teamCount: 2,
      game: "maths",
      topic: "bodmas",
    }, now);
    addPlayer(room, makePlayer("p2", "Ben", "t2", now), now);
    const question = beginMathRound(room, 2000, timings, seeded(3))!;
    expect(room.phase).toBe("answer");
    expect(room.answerOpensAt).toBe(2000);
    expect(question.prompt.length).toBeGreaterThan(0);
    expect(submitMathAnswer(room, "p1", String(question.answer), 2300, timings)).toBeNull();
    expect(room.phase).toBe("answer");
    expect(submitMathAnswer(room, "p2", String(question.answer), 2300, timings)).toBeNull();
    expect(room.phase).toBe("reveal");
    const payload = mathsRevealPayload(room)!;
    expect(payload.answer).toBe(evaluatePrompt(payload.prompt));
    expect(payload.fastest).toHaveLength(2);
    expect(payload.fastest[0]?.elapsedMs).toBe(payload.fastest[1]?.elapsedMs);
    expect(room.players[0]?.score).toBe(room.players[1]?.score);
    expect(parseMathsAnswer("12")).toBe(12);
    revealMathRound(room, 2400, timings);
    tickRoom(room, 2500, timings);
  });
});
