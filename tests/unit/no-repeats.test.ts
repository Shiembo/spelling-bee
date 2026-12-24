import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { chooseWord, rememberRoomWord, resetForReplay, createRoom, makePlayer, type WordEntry } from "../../src/shared/engine";
import { cleanHistory } from "../../src/shared/history";
import { generateMathsQuestion, spokenMathsPrompt, type MathsTopic } from "../../src/shared/maths";
import { beginMathRound } from "../../src/shared/maths-engine";
import { evaluatePrompt } from "./bodmas-eval";

const manifest = JSON.parse(readFileSync(new URL("../../data/audio-manifest.json", import.meta.url), "utf8")) as {
  words: Record<string, WordEntry & { heldOut?: boolean }>;
};

const bank: WordEntry[] = Object.values(manifest.words)
  .filter((entry) => !entry.heldOut)
  .map((entry) => ({
    id: entry.id,
    word: entry.word,
    sentence: entry.sentence,
    accept: entry.accept ?? [],
    category: entry.category,
    difficulty: entry.difficulty,
  }));

const settings = {
  difficulty: "easy" as const,
  category: "home" as const,
  rounds: 3,
  speakerMode: "everyone" as const,
  speakerId: null,
  teamMode: false,
  teamCount: 2 as const,
};

function seeded(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value = (value * 1664525 + 1013904223) >>> 0;
    return value / 0x100000000;
  };
}

describe("no repeats", () => {
  it("plays 10 games in one category without refusing or repeating inside a game", () => {
    const room = createRoom("HOME1", makePlayer("p1", "Ada", "t1", 1), settings, 1);
    const random = seeded(11);
    for (let game = 0; game < 10; game++) {
      const seen = new Set<string>();
      for (let round = 0; round < settings.rounds; round++) {
        const word = chooseWord(bank, settings, room.usedWordIds, room.gameWordIds, [room.players[0]!.recentWords], random);
        expect(word, `game ${game} round ${round}`).toBeTruthy();
        expect(seen.has(word!.id)).toBe(false);
        seen.add(word!.id);
        rememberRoomWord(room, word!.id);
        room.players[0]!.recentWords.push(word!.id);
      }
      resetForReplay(room, game + 2);
    }
    expect(room.usedWordIds.length).toBeGreaterThan(settings.rounds);
  });

  it("lets a second room avoid words the same players had recently", () => {
    const home = bank.filter((entry) => entry.category === "home" && entry.difficulty === "easy");
    const recent = home.slice(0, 5).map((entry) => entry.id);
    const random = seeded(4);
    for (let index = 0; index < 12; index++) {
      const word = chooseWord(bank, settings, [], [], [recent], random);
      expect(word).toBeTruthy();
      expect(recent.includes(word!.id)).toBe(false);
    }
  });

  it("rejects malformed history safely and ignores unknown word ids", () => {
    const known = new Set(bank.map((entry) => entry.id));
    expect(cleanHistory("nope", known)).toBeNull();
    expect(cleanHistory({ words: "cat", maths: [] }, known)).toBeNull();
    expect(cleanHistory({ words: [1], maths: [] }, known)).toBeNull();
    expect(cleanHistory({ words: ["bad id!"], maths: [] }, known)).toEqual({ words: [], maths: [], knowledge: [] });
    expect(cleanHistory({ words: [bank[0]!.id], maths: ["7 × ? = 56"] }, known)).toEqual({
      words: [bank[0]!.id],
      maths: ["7 × ? = 56"],
      knowledge: [],
    });
    expect(cleanHistory(undefined, known)).toEqual({ words: [], maths: [], knowledge: [] });
  });

  it("keeps maths questions from repeating across play again until the pool is reused oldest first", () => {
    const host = makePlayer("p1", "Ada", "t1", 1);
    const room = createRoom("MATH1", host, { ...settings, category: "all", game: "maths", topic: "tables" }, 1);
    const first = beginMathRound(room, 1000, undefined, seeded(2))!;
    resetForReplay(room, 2000);
    expect(room.usedMathIds).toContain(first.id);
    const later: string[] = [];
    for (let index = 0; index < 8; index++) {
      const question = beginMathRound(room, 3000 + index, undefined, seeded(20 + index))!;
      later.push(question.id);
      room.phase = "lobby";
      room.gameMathIds = [];
    }
    expect(later.includes(first.id)).toBe(false);
  });
});

describe("wider maths topics", () => {
  const topics: MathsTopic[] = ["mix", "addsub", "tables", "division", "bodmas"];
  const difficulties = ["easy", "medium", "hard"] as const;

  it("has enough distinct questions and every answer matches an independent calculation", () => {
    for (const difficulty of difficulties) {
      for (const topic of topics) {
        const random = seeded(difficulty.length * 40 + topic.length * 9);
        const ids = new Set<string>();
        let lastShape: string | null = null;
        for (let index = 0; index < 2500; index++) {
          const question = generateMathsQuestion(difficulty, topic, [], lastShape, random);
          expect(question, `${difficulty}/${topic}`).toBeTruthy();
          expect(evaluatePrompt(question!.prompt), question!.prompt).toBe(question!.answer);
          expect(Number.isInteger(question!.answer) && question!.answer >= 0).toBe(true);
          ids.add(question!.id);
          lastShape = question!.shape;
        }
        const minimum = topic === "tables" && difficulty === "easy" ? 150 : 400;
        expect(ids.size, `${difficulty}/${topic} distinct`).toBeGreaterThanOrEqual(minimum);
      }
    }
  });

  it("never repeats a mix type twice in a row and keeps BODMAS to about a quarter", () => {
    for (const difficulty of difficulties) {
      const random = seeded(90 + difficulty.length);
      let last: string | null = null;
      let bodmas = 0;
      const kinds = new Set<string>();
      for (let index = 0; index < 200; index++) {
        const question = generateMathsQuestion(difficulty, "mix", [], last, random)!;
        expect(question.shape).not.toBe(last);
        if (question.shape === "bodmas") bodmas += 1;
        kinds.add(question.shape);
        expect(evaluatePrompt(question.prompt)).toBe(question.answer);
        last = question.shape;
      }
      expect(bodmas / 200).toBeLessThanOrEqual(0.28);
      expect(kinds.size).toBeGreaterThan(8);
    }
  });

  it("describes missing-number prompts for screen readers", () => {
    expect(spokenMathsPrompt("7 × ? = 56")).toBe("7 times what number equals 56");
    expect(spokenMathsPrompt("? ÷ 7 = 8")).toBe("what number divided by 7 equals 8");
    expect(spokenMathsPrompt("Next: 2, 4, 6, 8, ?")).toBe("Next: 2, 4, 6, 8, what number");
    const question = generateMathsQuestion("easy", "tables", [], null, () => 0.99);
    expect(question?.prompt.includes("?") || question?.prompt.includes("×")).toBe(true);
  });
});
