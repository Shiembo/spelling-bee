import type { Difficulty } from "./constants.js";
import type { MathsQuestion, MathsTopic } from "./maths.js";

const TIMES = "×";
const DIVIDE = "÷";
const MINUS = "−";

export const MIX_KINDS = [
  "bodmas",
  "add",
  "sub",
  "tables",
  "share",
  "missing",
  "double",
  "half",
  "pattern",
  "fraction",
  "percent",
  "change",
  "clock",
  "calendar",
  "everyday",
] as const;

export type MixKind = (typeof MIX_KINDS)[number];

function randInt(random: () => number, min: number, max: number): number {
  return min + Math.floor(random() * (max - min + 1));
}

function pick<T>(random: () => number, items: T[]): T {
  return items[Math.floor(random() * items.length)] as T;
}

function make(
  prompt: string,
  answer: number,
  working: string,
  kind: MixKind,
  difficulty: Difficulty,
): MathsQuestion | null {
  if (!Number.isInteger(answer) || answer < 0) return null;
  if (prompt.length > 48) return null;
  return { id: prompt, prompt, answer, working, topic: "mix", shape: kind, difficulty };
}

function pickKind(lastKind: string | null, random: () => number): MixKind {
  const roll = random();
  if (roll < 0.2 && lastKind !== "bodmas") return "bodmas";
  const others = MIX_KINDS.filter((kind) => kind !== "bodmas" && kind !== lastKind);
  return pick(random, others.length ? others : MIX_KINDS.filter((kind) => kind !== "bodmas"));
}

export function mixQuestion(
  difficulty: Difficulty,
  lastKind: string | null,
  random: () => number,
  bodmas: () => MathsQuestion | null,
): MathsQuestion | null {
  for (let attempt = 0; attempt < 16; attempt++) {
    const kind = pickKind(lastKind, random);
    const built = kind === "bodmas" ? bodmas() : buildKind(kind, difficulty, random);
    if (built) return { ...built, topic: "mix", shape: kind };
  }
  return null;
}

function buildKind(kind: MixKind, difficulty: Difficulty, random: () => number): MathsQuestion | null {
  if (kind === "add") return addQuestion(difficulty, random);
  if (kind === "sub") return subQuestion(difficulty, random);
  if (kind === "tables") return tablesQuestion(difficulty, random);
  if (kind === "share") return shareQuestion(difficulty, random);
  if (kind === "missing") return missingQuestion(difficulty, random);
  if (kind === "double") return doubleQuestion(difficulty, random);
  if (kind === "half") return halfQuestion(difficulty, random);
  if (kind === "pattern") return patternQuestion(difficulty, random);
  if (kind === "fraction") return fractionQuestion(difficulty, random);
  if (kind === "percent") return percentQuestion(difficulty, random);
  if (kind === "change") return changeQuestion(difficulty, random);
  if (kind === "clock") return clockQuestion(difficulty, random);
  if (kind === "calendar") return calendarQuestion(difficulty, random);
  return everydayQuestion(difficulty, random);
}

function addQuestion(difficulty: Difficulty, random: () => number): MathsQuestion | null {
  if (difficulty === "easy") {
    const a = randInt(random, 2, 9);
    const b = randInt(random, 2, 9);
    return make(`${a} + ${b}`, a + b, `${a} + ${b} = ${a + b}`, "add", difficulty);
  }
  if (difficulty === "medium") {
    const a = randInt(random, 12, 48);
    const b = randInt(random, 11, 39);
    return make(`${a} + ${b}`, a + b, `${a} + ${b} = ${a + b}`, "add", difficulty);
  }
  const a = randInt(random, 16, 45);
  const b = randInt(random, 12, 35);
  const c = randInt(random, 6, 19);
  return make(`${a} + ${b} + ${c}`, a + b + c, `${a} + ${b} = ${a + b}, then ${a + b} + ${c} = ${a + b + c}`, "add", difficulty);
}

function subQuestion(difficulty: Difficulty, random: () => number): MathsQuestion | null {
  if (difficulty === "easy") {
    const b = randInt(random, 2, 9);
    const answer = randInt(random, 1, 9);
    return make(`${b + answer} ${MINUS} ${b}`, answer, `${b + answer} ${MINUS} ${b} = ${answer}`, "sub", difficulty);
  }
  if (difficulty === "medium") {
    const b = randInt(random, 12, 36);
    const answer = randInt(random, 8, 28);
    return make(`${b + answer} ${MINUS} ${b}`, answer, `${b + answer} ${MINUS} ${b} = ${answer}`, "sub", difficulty);
  }
  const b = randInt(random, 14, 32);
  const rest = randInt(random, 10, 28);
  const c = randInt(random, 4, 16);
  const a = b + rest;
  return make(`${a} ${MINUS} ${b} + ${c}`, rest + c, `${a} ${MINUS} ${b} = ${rest}, then ${rest} + ${c} = ${rest + c}`, "sub", difficulty);
}

function tablesQuestion(difficulty: Difficulty, random: () => number): MathsQuestion | null {
  const a = difficulty === "easy" ? pick(random, [2, 3, 4, 5, 10]) : difficulty === "medium" ? randInt(random, 2, 12) : randInt(random, 6, 12);
  const b = difficulty === "easy" ? randInt(random, 2, 10) : randInt(random, 3, 12);
  return make(`${a} ${TIMES} ${b}`, a * b, `${a} ${TIMES} ${b} = ${a * b}`, "tables", difficulty);
}

function shareQuestion(difficulty: Difficulty, random: () => number): MathsQuestion | null {
  const divisor = difficulty === "easy" ? randInt(random, 2, 5) : difficulty === "medium" ? randInt(random, 2, 10) : randInt(random, 3, 12);
  const each = difficulty === "easy" ? randInt(random, 2, 6) : randInt(random, 3, 12);
  const total = divisor * each;
  return make(`${total} shared by ${divisor}`, each, `${total} ${DIVIDE} ${divisor} = ${each}`, "share", difficulty);
}

function missingQuestion(difficulty: Difficulty, random: () => number): MathsQuestion | null {
  const a = difficulty === "easy" ? randInt(random, 2, 9) : randInt(random, 6, 18);
  const answer = difficulty === "easy" ? randInt(random, 2, 9) : randInt(random, 4, 16);
  if (random() < 0.5) return make(`? + ${a} = ${a + answer}`, answer, `${a + answer} ${MINUS} ${a} = ${answer}`, "missing", difficulty);
  return make(`${a} + ? = ${a + answer}`, answer, `${a + answer} ${MINUS} ${a} = ${answer}`, "missing", difficulty);
}

function doubleQuestion(difficulty: Difficulty, random: () => number): MathsQuestion | null {
  const n = difficulty === "easy" ? randInt(random, 2, 10) : difficulty === "medium" ? randInt(random, 6, 20) : randInt(random, 12, 35);
  return make(`Double ${n}`, n * 2, `${n} + ${n} = ${n * 2}`, "double", difficulty);
}

function halfQuestion(difficulty: Difficulty, random: () => number): MathsQuestion | null {
  const half = difficulty === "easy" ? randInt(random, 2, 10) : difficulty === "medium" ? randInt(random, 6, 20) : randInt(random, 12, 40);
  const n = half * 2;
  return make(`Half of ${n}`, half, `${n} ${DIVIDE} 2 = ${half}`, "half", difficulty);
}

function patternQuestion(difficulty: Difficulty, random: () => number): MathsQuestion | null {
  if (difficulty === "hard" && random() < 0.5) {
    const start = randInt(random, 2, 5);
    const terms = [start, start * 2, start * 4, start * 8];
    return make(`Next: ${terms.join(", ")}, ?`, start * 16, `${start * 8} ${TIMES} 2 = ${start * 16}`, "pattern", difficulty);
  }
  const step = difficulty === "easy" ? pick(random, [2, 5, 10]) : difficulty === "medium" ? pick(random, [3, 4, 6]) : pick(random, [7, 8, 9]);
  const start = difficulty === "easy" ? randInt(random, 1, 6) : randInt(random, 2, 12);
  const terms = [start, start + step, start + step * 2, start + step * 3];
  const next = start + step * 4;
  return make(`Next: ${terms.join(", ")}, ?`, next, `${terms[3]} + ${step} = ${next}`, "pattern", difficulty);
}

function fractionQuestion(difficulty: Difficulty, random: () => number): MathsQuestion | null {
  if (difficulty === "easy") {
    const answer = randInt(random, 2, 10);
    return make(`Half of ${answer * 2}`, answer, `${answer * 2} ${DIVIDE} 2 = ${answer}`, "fraction", difficulty);
  }
  if (difficulty === "medium" || random() < 0.5) {
    const answer = randInt(random, 2, 9);
    return make(`A quarter of ${answer * 4}`, answer, `${answer * 4} ${DIVIDE} 4 = ${answer}`, "fraction", difficulty);
  }
  const answer = randInt(random, 3, 12);
  return make(`A third of ${answer * 3}`, answer, `${answer * 3} ${DIVIDE} 3 = ${answer}`, "fraction", difficulty);
}

function percentQuestion(difficulty: Difficulty, random: () => number): MathsQuestion | null {
  const pct = difficulty === "easy" ? pick(random, [10, 50]) : pick(random, [10, 25, 50]);
  const base = pct === 10
    ? (difficulty === "hard" ? randInt(random, 4, 18) * 10 : randInt(random, 2, 9) * 10)
    : pct === 25
      ? randInt(random, 2, difficulty === "hard" ? 16 : 8) * 4
      : randInt(random, 2, difficulty === "hard" ? 20 : 12) * 2;
  const answer = (base * pct) / 100;
  return make(`${pct}% of ${base}`, answer, `${pct}% of ${base} = ${answer}`, "percent", difficulty);
}

function changeQuestion(difficulty: Difficulty, random: () => number): MathsQuestion | null {
  const note = difficulty === "easy" ? pick(random, [5, 10]) : difficulty === "medium" ? pick(random, [10, 20]) : 20;
  if (difficulty === "hard") {
    const a = randInt(random, 3, 8);
    const b = randInt(random, 2, 7);
    if (a + b >= note) return null;
    return make(`£${note} change, costs £${a} and £${b}`, note - a - b, `${a} + ${b} = ${a + b}, then ${note} ${MINUS} ${a + b} = ${note - a - b}`, "change", difficulty);
  }
  const cost = randInt(random, 1, note - 1);
  return make(`£${note} change, cost £${cost}`, note - cost, `${note} ${MINUS} ${cost} = ${note - cost}`, "change", difficulty);
}

function clockQuestion(difficulty: Difficulty, random: () => number): MathsQuestion | null {
  const hour = randInt(random, 1, 9);
  if (difficulty === "easy") {
    const start = pick(random, [0, 10, 20, 30]);
    const add = pick(random, [10, 15, 20]);
    const end = start + add;
    if (end >= 60) return null;
    return make(`Minutes from ${hour}:${pad(start)} to ${hour}:${pad(end)}`, add, `${end} ${MINUS} ${start} = ${add}`, "clock", difficulty);
  }
  const startMin = difficulty === "medium" ? pick(random, [5, 10, 15, 20, 25, 40]) : pick(random, [8, 12, 18, 24, 35, 42]);
  const endMin = difficulty === "medium" ? pick(random, [5, 10, 20, 30]) : pick(random, [5, 15, 25, 35]);
  const minutes = 60 - startMin + endMin;
  return make(`Minutes from ${hour}:${pad(startMin)} to ${hour + 1}:${pad(endMin)}`, minutes, `${60 - startMin} + ${endMin} = ${minutes}`, "clock", difficulty);
}

function calendarQuestion(difficulty: Difficulty, random: () => number): MathsQuestion | null {
  const kind = pick(random, ["weeks", "days", "dozen"]);
  if (kind === "weeks") {
    const weeks = difficulty === "easy" ? randInt(random, 2, 4) : randInt(random, 2, 8);
    return make(`Days in ${weeks} weeks`, weeks * 7, `${weeks} ${TIMES} 7 = ${weeks * 7}`, "calendar", difficulty);
  }
  if (kind === "days") {
    const weeks = difficulty === "easy" ? randInt(random, 2, 5) : randInt(random, 3, 9);
    return make(`Weeks in ${weeks * 7} days`, weeks, `${weeks * 7} ${DIVIDE} 7 = ${weeks}`, "calendar", difficulty);
  }
  const dozens = difficulty === "easy" ? randInt(random, 2, 4) : randInt(random, 2, 8);
  return make(`Eggs in ${dozens} dozen`, dozens * 12, `${dozens} ${TIMES} 12 = ${dozens * 12}`, "calendar", difficulty);
}

function everydayQuestion(difficulty: Difficulty, random: () => number): MathsQuestion | null {
  const items = [
    { one: "Legs on", unit: "dogs", each: 4 },
    { one: "Legs on", unit: "cats", each: 4 },
    { one: "Wheels on", unit: "bikes", each: 2 },
    { one: "Wheels on", unit: "cars", each: 4 },
    { one: "Eyes on", unit: "people", each: 2 },
  ];
  const item = pick(random, items);
  const count = difficulty === "easy" ? randInt(random, 2, 5) : difficulty === "medium" ? randInt(random, 3, 8) : randInt(random, 4, 12);
  return make(`${item.one} ${count} ${item.unit}`, count * item.each, `${count} ${TIMES} ${item.each} = ${count * item.each}`, "everyday", difficulty);
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

export function isMixTopic(topic: MathsTopic): boolean {
  return topic === "mix" || topic === "mixed";
}
