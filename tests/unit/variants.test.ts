import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { answersMatch, markAttempt, spellingLine } from "../../src/shared/matching";
import { scoreAnswer } from "../../src/shared/scoring";

interface WordRow {
  id: string;
  word: string;
  accept: string[];
  sentence: string;
}

const bank = JSON.parse(readFileSync(new URL("../../data/words.json", import.meta.url), "utf8")) as { words: WordRow[] };
const manifest = JSON.parse(readFileSync(new URL("../../data/audio-manifest.json", import.meta.url), "utf8")) as {
  words: Record<string, { word: string; accept?: string[] }>;
};

/** Every British spelling in the bank that has a recognised American form. */
const required: Record<string, string> = {
  colour: "color",
  grey: "gray",
  metre: "meter",
  litre: "liter",
  theatre: "theater",
  defence: "defense",
  organiser: "organizer",
  synchronised: "synchronized",
  analyse: "analyze",
  jewellery: "jewelry",
  woollen: "woolen",
  manoeuvre: "maneuver",
  sulphur: "sulfur",
  yoghurt: "yogurt",
  pyjamas: "pajamas",
  tyre: "tire",
  mould: "mold",
  cosy: "cozy",
  doughnut: "donut",
  omelette: "omelet",
  lasagne: "lasagna",
  programme: "program",
  sabre: "saber",
};

/** Words that match a British-looking pattern but are spelled the same in American English. */
const sameSpelling = new Set([
  "gazelle",
  "courgette",
  "mayonnaise",
  "hollandaise",
  "quesadilla",
  "worcestershire",
  "bouillabaisse",
  "marseille",
  "ball",
  "score",
  "tournament",
  "football",
  "atmosphere",
  "satellite",
  "constellation",
  "interstellar",
  "hemisphere",
  "hill",
  "valley",
  "wall",
  "pillow",
  "journalist",
  "bell",
  "cello",
  "tambourine",
  "holly",
  "mistletoe",
  "snowfall",
]);

const patterns = [
  /our/i,
  /re$/i,
  /is(e|ed|er|ing)$/i,
  /ys(e|ed|er|ing)$/i,
  /ae/i,
  /oe/i,
  /ll/i,
  /ogue$/i,
  /(grey|tyre|pyjama|aluminium|sulph|mould|moult|cosy|yogh|omelette|doughnut|lasagne|jewel|woollen|programme|defence|offence|licence|practise|manoeuv|centre|theatre|metre|litre|kerb|plough|draught|cheque|storey|moustache|whisky|gaol|aeroplane|liquorice|ageing|judgement|fulfil|skilful|marvell|travell|cancell|encyclop|anaem|archae|paed|haem|caesium|foetus|oestrogen)/i,
];

describe("British and American spellings", () => {
  it("records the American form for every listed British variant", () => {
    const byWord = new Map(bank.words.map((entry) => [entry.word.toLowerCase(), entry]));
    for (const [british, american] of Object.entries(required)) {
      const entry = byWord.get(british);
      expect(entry, british).toBeTruthy();
      expect(entry?.accept.map((item) => item.toLowerCase())).toEqual([american]);
      expect(answersMatch(american, entry!.word, entry!.accept)).toBe(true);
      expect(answersMatch(american.toUpperCase(), entry!.word, entry!.accept)).toBe(true);
      expect(markAttempt(american, entry!.word, entry!.accept).every((mark) => mark.mark === "ok")).toBe(true);
      expect(spellingLine(entry!.word, entry!.accept)).toBe(`${entry!.word}, also ${american}`);
    }
  });

  it("audits the whole list for British patterns that need an American form", () => {
    const recorded = new Set(Object.keys(required));
    for (const entry of bank.words) {
      const word = entry.word.toLowerCase();
      const looksBritish = patterns.some((pattern) => pattern.test(entry.word));
      if (!looksBritish) {
        expect(entry.accept, entry.word).toEqual([]);
        continue;
      }
      if (recorded.has(word)) {
        expect(entry.accept.map((item) => item.toLowerCase())).toEqual([required[word]]);
      } else {
        expect(sameSpelling.has(word), `${entry.word} needs an American spelling or a same-spelling note`).toBe(true);
        expect(entry.accept, entry.word).toEqual([]);
      }
    }
    expect(bank.words.filter((entry) => entry.accept.length > 0)).toHaveLength(Object.keys(required).length);
  });

  it("keeps the live audio manifest in step with the word list", () => {
    for (const entry of bank.words) {
      const live = manifest.words[entry.id];
      expect(live, entry.id).toBeTruthy();
      expect(live?.word).toBe(entry.word);
      expect(live?.accept ?? []).toEqual(entry.accept);
    }
  });

  it("does not treat a different word as an American spelling", () => {
    const banned = ["zucchini", "eggplant", "cookie", "sweater", "center", "airplane", "snowpea"];
    for (const entry of bank.words) {
      for (const variant of entry.accept) {
        expect(banned.includes(variant.toLowerCase()), `${entry.word} accepts ${variant}`).toBe(false);
      }
    }
    const chameleon = bank.words.find((entry) => entry.word === "chameleon");
    expect(chameleon?.accept ?? []).toEqual([]);
  });

  it("gives the same points for the American spelling", () => {
    const british = scoreAnswer({ correct: true, elapsedMs: 2000, answerMs: 20000, streakAfter: 2, finalRound: false });
    const americanCorrect = answersMatch("color", "colour", ["color"]);
    const american = scoreAnswer({ correct: americanCorrect, elapsedMs: 2000, answerMs: 20000, streakAfter: 2, finalRound: false });
    expect(american.total).toBe(british.total);
    expect(american.total).toBeGreaterThan(0);
  });

  it("leaves aluminium out because the two forms are pronounced differently", () => {
    expect(bank.words.some((entry) => entry.word.toLowerCase() === "aluminium")).toBe(false);
    expect(bank.words.some((entry) => entry.word.toLowerCase() === "aluminum")).toBe(false);
  });
});
