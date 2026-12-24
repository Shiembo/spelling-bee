import { writeFileSync } from "node:fs";
import { CATEGORIES, WORDS } from "./wordbank.mjs";

const words = WORDS.map((entry, index) => ({
  id: `${entry.category}-${entry.difficulty}-${String(index + 1).padStart(3, "0")}`,
  word: entry.word,
  sentence: entry.sentence,
  accept: entry.accept ?? [],
  category: entry.category,
  difficulty: entry.difficulty,
}));

writeFileSync(new URL("../data/words.json", import.meta.url), JSON.stringify({ version: 1, locale: "en-GB", categories: CATEGORIES, words }, null, 2));
console.log(`wrote ${words.length} words`);
