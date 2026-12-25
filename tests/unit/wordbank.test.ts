import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

interface WordRow {
  id: string;
  word: string;
  sentence: string;
  accept: string[];
  category: string;
  difficulty: string;
}

interface ManifestClip {
  file: string;
  durationMs: number;
}

interface ManifestWord extends WordRow {
  heldOut?: boolean;
  clips: { word: ManifestClip; slow: ManifestClip; sentence: ManifestClip };
}

const bank = JSON.parse(readFileSync(new URL("../../data/words.json", import.meta.url), "utf8")) as {
  words: WordRow[];
};
const manifest = JSON.parse(readFileSync(new URL("../../data/audio-manifest.json", import.meta.url), "utf8")) as {
  words: Record<string, ManifestWord>;
};
const audioDir = new URL("../../data/audio/", import.meta.url);

describe("word bank and clips", () => {
  it("keeps words.json and the audio manifest in step", () => {
    expect(Object.keys(manifest.words)).toHaveLength(bank.words.length);
    const seen = new Set<string>();
    for (const entry of bank.words) {
      const live = manifest.words[entry.id];
      expect(live, entry.id).toBeTruthy();
      expect(live.word).toBe(entry.word);
      expect(live.sentence).toBe(entry.sentence);
      expect(live.accept ?? []).toEqual(entry.accept);
      expect(live.category).toBe(entry.category);
      expect(live.difficulty).toBe(entry.difficulty);
      expect(seen.has(entry.word.toLowerCase()), entry.word).toBe(false);
      seen.add(entry.word.toLowerCase());
    }
  });

  it("keeps opaque clip names and leaves no orphaned audio", () => {
    const used = new Set<string>();
    for (const entry of Object.values(manifest.words)) {
      for (const kind of ["word", "slow", "sentence"] as const) {
        const clip = entry.clips[kind];
        expect(clip.file, `${entry.id} ${kind}`).toMatch(/^[0-9a-f]{20}\.mp3$/);
        expect(clip.file.toLowerCase().includes(entry.word.toLowerCase()), clip.file).toBe(false);
        expect(clip.durationMs).toBeGreaterThan(200);
        used.add(clip.file);
      }
    }
    const files = readdirSync(audioDir).filter((name) => name.endsWith(".mp3"));
    expect(files.sort()).toEqual([...used].sort());
  });

  it("gives homophones a sentence that makes the meaning clear", () => {
    const pear = bank.words.find((entry) => entry.word === "pear");
    if (pear) {
      expect(pear.sentence.toLowerCase()).toMatch(/fruit|ripe|slice|eat|tree|orchard/);
      expect(pear.sentence.toLowerCase()).not.toMatch(/\bpair\b/);
    }
    const night = bank.words.find((entry) => entry.word === "night");
    expect(night?.sentence.toLowerCase()).toMatch(/sky|dark|evening|stars/);
    const flower = bank.words.find((entry) => entry.word === "flower");
    expect(flower?.sentence.toLowerCase()).toMatch(/petal|yellow|garden|sunshine|bloom|plant|opened/);
  });
});
