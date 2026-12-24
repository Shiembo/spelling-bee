import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { pickWord, type WordEntry } from "../../src/shared/engine";

interface ManifestWord {
  id: string;
  word: string;
  category: string;
  difficulty: WordEntry["difficulty"];
  heldOut?: boolean;
  slowOk?: boolean;
  sentence: string;
  accept?: string[];
}

const manifest = JSON.parse(readFileSync(new URL("../../data/audio-manifest.json", import.meta.url), "utf8")) as {
  words: Record<string, ManifestWord>;
};

describe("playable word bank", () => {
  it("keeps every category and difficulty able to start a game without repeating a word", () => {
    const counts = new Map<string, number>();
    for (const entry of Object.values(manifest.words)) {
      const key = `${entry.category}/${entry.difficulty}`;
      if (!counts.has(key)) counts.set(key, 0);
      if (!entry.heldOut) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    expect(counts.size).toBe(36);
    for (const [key, count] of counts) {
      expect(count, key).toBeGreaterThanOrEqual(3);
    }
  });

  it("does not repeat a word once the unused list is empty", () => {
    const bank: WordEntry[] = [{
      id: "w1",
      word: "rabbit",
      sentence: "The rabbit hopped.",
      accept: [],
      category: "animals",
      difficulty: "easy",
    }];
    expect(pickWord(bank, { difficulty: "easy", category: "animals", rounds: 3, speakerMode: "everyone", speakerId: null }, ["w1"])).toBeNull();
  });

  it("keeps colour in play so the American spelling can be marked", () => {
    const colour = Object.values(manifest.words).find((entry) => entry.word === "colour");
    expect(colour).toBeTruthy();
    expect(colour?.heldOut ?? false).toBe(false);
  });
});
