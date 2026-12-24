import type { Difficulty } from "./constants.js";
import { mixQuestion } from "./maths-mix.js";

export type GameId = "spelling" | "maths" | "knowledge";
export type MathsTopic = "mix" | "bodmas" | "mixed" | "addsub" | "tables" | "division";

export const MATHS_TOPICS: { id: MathsTopic; label: string }[] = [
  { id: "mix", label: "Mix it up" },
  { id: "bodmas", label: "BODMAS" },
  { id: "addsub", label: "Adding and taking away" },
  { id: "tables", label: "Times tables" },
  { id: "division", label: "Division" },
];

export const MATHS_DIFFICULTY_HINTS: Record<Difficulty, string> = {
  easy: "Quick ones, about age 8",
  medium: "A little more to hold in your head",
  hard: "Bigger numbers, or one more step",
};

export interface MathsQuestion {
  id: string;
  prompt: string;
  answer: number;
  working: string;
  topic: MathsTopic;
  shape: string;
  difficulty: Difficulty;
}

const TIMES = "×";
const DIVIDE = "÷";
const MINUS = "−";

export function isMathsTopic(value: string | undefined): value is MathsTopic {
  return MATHS_TOPICS.some((topic) => topic.id === value);
}

export function isGameId(value: string | undefined): value is GameId {
  return value === "spelling" || value === "maths" || value === "knowledge";
}

export function mathsWindowMs(difficulty: Difficulty): number {
  if (difficulty === "easy") return 20_000;
  if (difficulty === "hard") return 18_000;
  return 16_000;
}

export function parseMathsAnswer(text: string): number | null {
  const cleaned = text.trim();
  if (!/^\d{1,6}$/.test(cleaned)) return null;
  return Number(cleaned);
}

export function scoreMathsAnswer(input: {
  correct: boolean;
  elapsedMs: number;
  answerMs: number;
  streakAfter: number;
  finalRound: boolean;
}): { total: number } {
  if (!input.correct) return { total: 0 };
  const windowMs = Math.max(1, input.answerMs);
  const elapsed = Math.min(windowMs, Math.max(0, input.elapsedMs));
  const remaining = 1 - elapsed / windowMs;
  const speed = Math.round(800 * remaining);
  const base = 200;
  const streak = Math.min(150, Math.max(0, input.streakAfter - 1) * 30);
  const raw = base + speed + streak;
  return { total: input.finalRound ? raw * 2 : raw };
}

export function formatSeconds(ms: number): string {
  return (Math.max(0, ms) / 1000).toFixed(1);
}

function randInt(random: () => number, min: number, max: number): number {
  return min + Math.floor(random() * (max - min + 1));
}

function pick<T>(random: () => number, items: T[]): T {
  return items[Math.floor(random() * items.length)] as T;
}

function whole(value: number): boolean {
  return Number.isInteger(value) && value >= 0;
}

function question(
  prompt: string,
  answer: number,
  working: string,
  topic: MathsTopic,
  shape: string,
  difficulty: Difficulty,
): MathsQuestion | null {
  if (!whole(answer)) return null;
  return { id: prompt, prompt, answer, working, topic, shape, difficulty };
}

function pickShape(shapes: string[], lastShape: string | null, random: () => number): string {
  const unused = lastShape ? shapes.filter((shape) => shape !== lastShape) : shapes;
  return pick(random, unused.length ? unused : shapes);
}

const EASY_BODMAS = [
  "add-mul", "add-div", "sub-mul", "sub-div", "mul-add", "mul-sub", "div-add", "div-sub",
] as const;

const MEDIUM_BODMAS = [
  "bracket-sub-mul-add",
  "bracket-add-mul-sub",
  "add-bracket-sub-mul",
  "mul-bracket-add-sub",
  "bracket-add-div-add",
  "bracket-sub-div-mul",
  "add-mul-bracket-sub",
  "bracket-add-mul-bracket-sub",
] as const;

const HARD_BODMAS = [
  "square-sub-mul",
  "square-add-div",
  "bracket-mul-sub",
  "mul-add-mul",
  "square-bracket-div",
  "div-add-square",
] as const;

function easyBodmas(shape: string, difficulty: Difficulty, random: () => number): MathsQuestion | null {
  if (shape === "add-mul") {
    const b = randInt(random, 2, 6);
    const c = randInt(random, 2, 6);
    const a = randInt(random, 1, 9);
    const product = b * c;
    return question(`${a} + ${b} ${TIMES} ${c}`, a + product, `${b} ${TIMES} ${c} = ${product}, then ${a} + ${product} = ${a + product}`, "bodmas", shape, difficulty);
  }
  if (shape === "add-div") {
    const c = randInt(random, 2, 5);
    const q = randInt(random, 2, 6);
    const b = c * q;
    const a = randInt(random, 1, 9);
    return question(`${a} + ${b} ${DIVIDE} ${c}`, a + q, `${b} ${DIVIDE} ${c} = ${q}, then ${a} + ${q} = ${a + q}`, "bodmas", shape, difficulty);
  }
  if (shape === "sub-mul") {
    const b = randInt(random, 2, 5);
    const c = randInt(random, 2, 5);
    const product = b * c;
    const rest = randInt(random, 1, 8);
    const a = product + rest;
    return question(`${a} ${MINUS} ${b} ${TIMES} ${c}`, rest, `${b} ${TIMES} ${c} = ${product}, then ${a} ${MINUS} ${product} = ${rest}`, "bodmas", shape, difficulty);
  }
  if (shape === "sub-div") {
    const c = randInt(random, 2, 5);
    const q = randInt(random, 2, 6);
    const b = c * q;
    const rest = randInt(random, 1, 8);
    const a = q + rest;
    return question(`${a} ${MINUS} ${b} ${DIVIDE} ${c}`, rest, `${b} ${DIVIDE} ${c} = ${q}, then ${a} ${MINUS} ${q} = ${rest}`, "bodmas", shape, difficulty);
  }
  if (shape === "mul-add") {
    const a = randInt(random, 2, 6);
    const b = randInt(random, 2, 6);
    const c = randInt(random, 1, 9);
    const product = a * b;
    return question(`${a} ${TIMES} ${b} + ${c}`, product + c, `${a} ${TIMES} ${b} = ${product}, then ${product} + ${c} = ${product + c}`, "bodmas", shape, difficulty);
  }
  if (shape === "mul-sub") {
    const a = randInt(random, 2, 6);
    const b = randInt(random, 2, 6);
    const product = a * b;
    const c = randInt(random, 1, Math.min(9, product));
    return question(`${a} ${TIMES} ${b} ${MINUS} ${c}`, product - c, `${a} ${TIMES} ${b} = ${product}, then ${product} ${MINUS} ${c} = ${product - c}`, "bodmas", shape, difficulty);
  }
  if (shape === "div-add") {
    const b = randInt(random, 2, 5);
    const q = randInt(random, 2, 6);
    const a = b * q;
    const c = randInt(random, 1, 9);
    return question(`${a} ${DIVIDE} ${b} + ${c}`, q + c, `${a} ${DIVIDE} ${b} = ${q}, then ${q} + ${c} = ${q + c}`, "bodmas", shape, difficulty);
  }
  const b = randInt(random, 2, 5);
  const q = randInt(random, 3, 8);
  const a = b * q;
  const c = randInt(random, 1, q);
  return question(`${a} ${DIVIDE} ${b} ${MINUS} ${c}`, q - c, `${a} ${DIVIDE} ${b} = ${q}, then ${q} ${MINUS} ${c} = ${q - c}`, "bodmas", shape, difficulty);
}

function mediumBodmas(shape: string, difficulty: Difficulty, random: () => number): MathsQuestion | null {
  if (shape === "bracket-sub-mul-add") {
    const b = randInt(random, 1, 6);
    const a = b + randInt(random, 2, 7);
    const inner = a - b;
    const c = randInt(random, 2, 6);
    const product = inner * c;
    const d = randInt(random, 1, 9);
    return question(
      `(${a} ${MINUS} ${b}) ${TIMES} ${c} + ${d}`,
      product + d,
      `${a} ${MINUS} ${b} = ${inner}, then ${inner} ${TIMES} ${c} = ${product}, then ${product} + ${d} = ${product + d}`,
      "bodmas",
      shape,
      difficulty,
    );
  }
  if (shape === "bracket-add-mul-sub") {
    const a = randInt(random, 2, 8);
    const b = randInt(random, 2, 8);
    const inner = a + b;
    const c = randInt(random, 2, 5);
    const product = inner * c;
    const d = randInt(random, 1, Math.min(12, product));
    return question(
      `(${a} + ${b}) ${TIMES} ${c} ${MINUS} ${d}`,
      product - d,
      `${a} + ${b} = ${inner}, then ${inner} ${TIMES} ${c} = ${product}, then ${product} ${MINUS} ${d} = ${product - d}`,
      "bodmas",
      shape,
      difficulty,
    );
  }
  if (shape === "add-bracket-sub-mul") {
    const c = randInt(random, 1, 5);
    const b = c + randInt(random, 2, 6);
    const inner = b - c;
    const d = randInt(random, 2, 6);
    const product = inner * d;
    const a = randInt(random, 2, 12);
    return question(
      `${a} + (${b} ${MINUS} ${c}) ${TIMES} ${d}`,
      a + product,
      `${b} ${MINUS} ${c} = ${inner}, then ${inner} ${TIMES} ${d} = ${product}, then ${a} + ${product} = ${a + product}`,
      "bodmas",
      shape,
      difficulty,
    );
  }
  if (shape === "mul-bracket-add-sub") {
    const b = randInt(random, 2, 6);
    const c = randInt(random, 2, 6);
    const inner = b + c;
    const a = randInt(random, 2, 5);
    const product = a * inner;
    const d = randInt(random, 1, Math.min(10, product));
    return question(
      `${a} ${TIMES} (${b} + ${c}) ${MINUS} ${d}`,
      product - d,
      `${b} + ${c} = ${inner}, then ${a} ${TIMES} ${inner} = ${product}, then ${product} ${MINUS} ${d} = ${product - d}`,
      "bodmas",
      shape,
      difficulty,
    );
  }
  if (shape === "bracket-add-div-add") {
    const c = randInt(random, 2, 5);
    const q = randInt(random, 2, 6);
    const sum = c * q;
    const a = randInt(random, 2, sum - 2);
    const b = sum - a;
    if (b < 1) return null;
    const d = randInt(random, 1, 9);
    return question(
      `(${a} + ${b}) ${DIVIDE} ${c} + ${d}`,
      q + d,
      `${a} + ${b} = ${sum}, then ${sum} ${DIVIDE} ${c} = ${q}, then ${q} + ${d} = ${q + d}`,
      "bodmas",
      shape,
      difficulty,
    );
  }
  if (shape === "bracket-sub-div-mul") {
    const c = randInt(random, 2, 5);
    const q = randInt(random, 2, 6);
    const inner = c * q;
    const b = randInt(random, 1, 6);
    const a = inner + b;
    const d = randInt(random, 2, 5);
    return question(
      `(${a} ${MINUS} ${b}) ${DIVIDE} ${c} ${TIMES} ${d}`,
      q * d,
      `${a} ${MINUS} ${b} = ${inner}, then ${inner} ${DIVIDE} ${c} = ${q}, then ${q} ${TIMES} ${d} = ${q * d}`,
      "bodmas",
      shape,
      difficulty,
    );
  }
  if (shape === "add-mul-bracket-sub") {
    const d = randInt(random, 1, 5);
    const c = d + randInt(random, 2, 6);
    const inner = c - d;
    const b = randInt(random, 2, 6);
    const product = b * inner;
    const a = randInt(random, 2, 12);
    return question(
      `${a} + ${b} ${TIMES} (${c} ${MINUS} ${d})`,
      a + product,
      `${c} ${MINUS} ${d} = ${inner}, then ${b} ${TIMES} ${inner} = ${product}, then ${a} + ${product} = ${a + product}`,
      "bodmas",
      shape,
      difficulty,
    );
  }
  const b = randInt(random, 1, 5);
  const a = b + randInt(random, 2, 6);
  const left = a - b;
  const d = randInt(random, 1, 4);
  const c = d + randInt(random, 2, 5);
  const right = c - d;
  return question(
    `(${a} ${MINUS} ${b}) ${TIMES} (${c} ${MINUS} ${d})`,
    left * right,
    `${a} ${MINUS} ${b} = ${left}, ${c} ${MINUS} ${d} = ${right}, then ${left} ${TIMES} ${right} = ${left * right}`,
    "bodmas",
    shape,
    difficulty,
  );
}

function hardBodmas(shape: string, difficulty: Difficulty, random: () => number): MathsQuestion | null {
  if (shape === "square-sub-mul") {
    const a = randInt(random, 4, 9);
    const b = randInt(random, 2, 6);
    const c = randInt(random, 2, 5);
    const square = a * a;
    const product = b * c;
    if (square < product) return null;
    return question(`${a}² ${MINUS} ${b} ${TIMES} ${c}`, square - product, `${a}² = ${square}, ${b} ${TIMES} ${c} = ${product}, then ${square} ${MINUS} ${product} = ${square - product}`, "bodmas", shape, difficulty);
  }
  if (shape === "square-add-div") {
    const a = randInt(random, 3, 8);
    const d = randInt(random, 2, 5);
    const q = randInt(random, 2, 6);
    const square = a * a;
    return question(`${a}² + ${d * q} ${DIVIDE} ${d}`, square + q, `${a}² = ${square}, ${d * q} ${DIVIDE} ${d} = ${q}, then ${square} + ${q} = ${square + q}`, "bodmas", shape, difficulty);
  }
  if (shape === "bracket-mul-sub") {
    const b = randInt(random, 2, 6);
    const a = b + randInt(random, 2, 6);
    const c = randInt(random, 2, 5);
    const d = randInt(random, 1, 8);
    const inner = a - b;
    const product = inner * c;
    if (product < d) return null;
    return question(`(${a} ${MINUS} ${b}) ${TIMES} ${c} ${MINUS} ${d}`, product - d, `${a} ${MINUS} ${b} = ${inner}, then ${inner} ${TIMES} ${c} = ${product}, then ${product} ${MINUS} ${d} = ${product - d}`, "bodmas", shape, difficulty);
  }
  if (shape === "mul-add-mul") {
    const a = randInt(random, 2, 6);
    const b = randInt(random, 2, 6);
    const c = randInt(random, 2, 5);
    const d = randInt(random, 2, 5);
    return question(`${a} ${TIMES} ${b} + ${c} ${TIMES} ${d}`, a * b + c * d, `${a} ${TIMES} ${b} = ${a * b}, ${c} ${TIMES} ${d} = ${c * d}, then ${a * b} + ${c * d} = ${a * b + c * d}`, "bodmas", shape, difficulty);
  }
  if (shape === "square-bracket-div") {
    const a = randInt(random, 3, 8);
    const d = randInt(random, 2, 4);
    const q = randInt(random, 2, 5);
    const inner = d * q;
    const c = randInt(random, 1, inner - 1);
    const b = inner + c;
    const square = a * a;
    if (square < q) return null;
    return question(`${a}² ${MINUS} (${b} ${MINUS} ${c}) ${DIVIDE} ${d}`, square - q, `${a}² = ${square}, ${b} ${MINUS} ${c} = ${inner}, ${inner} ${DIVIDE} ${d} = ${q}, then ${square} ${MINUS} ${q} = ${square - q}`, "bodmas", shape, difficulty);
  }
  const a = randInt(random, 3, 8);
  const d = randInt(random, 2, 5);
  const q = randInt(random, 2, 6);
  const square = a * a;
  return question(`${d * q} ${DIVIDE} ${d} + ${a}²`, q + square, `${d * q} ${DIVIDE} ${d} = ${q}, ${a}² = ${square}, then ${q} + ${square} = ${q + square}`, "bodmas", shape, difficulty);
}

function addSubQuestion(difficulty: Difficulty, lastShape: string | null, random: () => number): MathsQuestion | null {
  const shapes = difficulty === "easy"
    ? ["add", "sub", "add3", "miss-add", "miss-sub"]
    : difficulty === "medium"
      ? ["add2", "sub2", "miss-add2"]
      : ["add-add", "add-sub", "sub-add", "miss-add3"];
  const shape = pickShape(shapes, lastShape, random);
  if (shape === "add") {
    const a = randInt(random, 2, 12);
    const b = randInt(random, 2, 12);
    return question(`${a} + ${b}`, a + b, `${a} + ${b} = ${a + b}`, "addsub", shape, difficulty);
  }
  if (shape === "add3") {
    const a = randInt(random, 1, 9);
    const b = randInt(random, 1, 9);
    const c = randInt(random, 1, 9);
    return question(`${a} + ${b} + ${c}`, a + b + c, `${a} + ${b} = ${a + b}, then ${a + b} + ${c} = ${a + b + c}`, "addsub", shape, difficulty);
  }
  if (shape === "miss-add") {
    const a = randInt(random, 2, 12);
    const answer = randInt(random, 1, 12);
    return question(`${a} + ? = ${a + answer}`, answer, `${a + answer} − ${a} = ${answer}`, "addsub", shape, difficulty);
  }
  if (shape === "miss-sub") {
    const answer = randInt(random, 2, 12);
    const b = randInt(random, 1, 9);
    return question(`? − ${b} = ${answer}`, answer + b, `${answer} + ${b} = ${answer + b}`, "addsub", shape, difficulty);
  }
  if (shape === "miss-add2") {
    const a = randInt(random, 12, 48);
    const answer = randInt(random, 11, 39);
    return question(`${a} + ? = ${a + answer}`, answer, `${a + answer} − ${a} = ${answer}`, "addsub", shape, difficulty);
  }
  if (shape === "miss-add3") {
    const a = randInt(random, 10, 30);
    const b = randInt(random, 8, 24);
    const answer = randInt(random, 6, 20);
    return question(`${a} + ${b} + ? = ${a + b + answer}`, answer, `${a} + ${b} = ${a + b}, then ${a + b + answer} − ${a + b} = ${answer}`, "addsub", shape, difficulty);
  }
  if (shape === "sub") {
    const b = randInt(random, 2, 10);
    const answer = randInt(random, 0, 12);
    const a = b + answer;
    return question(`${a} ${MINUS} ${b}`, answer, `${a} ${MINUS} ${b} = ${answer}`, "addsub", shape, difficulty);
  }
  if (shape === "add2") {
    const a = randInt(random, 12, 68);
    const b = randInt(random, 11, 59);
    return question(`${a} + ${b}`, a + b, `${a} + ${b} = ${a + b}`, "addsub", shape, difficulty);
  }
  if (shape === "sub2") {
    const b = randInt(random, 12, 48);
    const answer = randInt(random, 8, 50);
    const a = b + answer;
    return question(`${a} ${MINUS} ${b}`, answer, `${a} ${MINUS} ${b} = ${answer}`, "addsub", shape, difficulty);
  }
  if (shape === "add-add") {
    const a = randInt(random, 14, 40);
    const b = randInt(random, 12, 35);
    const c = randInt(random, 8, 24);
    return question(`${a} + ${b} + ${c}`, a + b + c, `${a} + ${b} = ${a + b}, then ${a + b} + ${c} = ${a + b + c}`, "addsub", shape, difficulty);
  }
  if (shape === "add-sub") {
    const a = randInt(random, 20, 55);
    const b = randInt(random, 12, 30);
    const sum = a + b;
    const c = randInt(random, 8, Math.min(28, sum));
    return question(`${a} + ${b} ${MINUS} ${c}`, sum - c, `${a} + ${b} = ${sum}, then ${sum} ${MINUS} ${c} = ${sum - c}`, "addsub", shape, difficulty);
  }
  const b = randInt(random, 10, 28);
  const rest = randInt(random, 8, 30);
  const a = b + rest;
  const c = randInt(random, 6, 22);
  return question(`${a} ${MINUS} ${b} + ${c}`, rest + c, `${a} ${MINUS} ${b} = ${rest}, then ${rest} + ${c} = ${rest + c}`, "addsub", shape, difficulty);
}

function tablesQuestion(difficulty: Difficulty, lastShape: string | null, random: () => number): MathsQuestion | null {
  const shapes = difficulty === "easy"
    ? ["table", "miss-right", "miss-left"]
    : difficulty === "medium"
      ? ["table", "miss-right", "miss-left", "triple"]
      : ["table", "table-hi", "miss-right", "miss-left", "two-by-one"];
  const shape = pickShape(shapes, lastShape, random);
  if (shape === "triple") {
    const a = randInt(random, 2, 6);
    const b = randInt(random, 2, 6);
    const c = randInt(random, 2, 5);
    return question(`${a} ${TIMES} ${b} ${TIMES} ${c}`, a * b * c, `${a} ${TIMES} ${b} = ${a * b}, then ${a * b} ${TIMES} ${c} = ${a * b * c}`, "tables", shape, difficulty);
  }
  let a: number;
  let b: number;
  if (difficulty === "easy") {
    a = pick(random, [2, 3, 4, 5, 10]);
    b = randInt(random, 1, 10);
  } else if (difficulty === "medium") {
    a = randInt(random, 2, 12);
    b = randInt(random, 2, 12);
  } else if (shape === "two-by-one") {
    a = randInt(random, 11, 20);
    b = randInt(random, 2, 12);
  } else if (shape === "table-hi") {
    a = randInt(random, 12, 20);
    b = randInt(random, 2, 12);
  } else if (difficulty === "hard") {
    a = randInt(random, 6, 20);
    b = randInt(random, 2, 12);
  } else {
    a = randInt(random, 6, 12);
    b = randInt(random, 3, 12);
  }
  const product = a * b;
  if (shape === "miss-right") {
    return question(`${a} ${TIMES} ? = ${product}`, b, `${product} ${DIVIDE} ${a} = ${b}`, "tables", shape, difficulty);
  }
  if (shape === "miss-left") {
    return question(`? ${TIMES} ${a} = ${product}`, b, `${product} ${DIVIDE} ${a} = ${b}`, "tables", shape, difficulty);
  }
  return question(`${a} ${TIMES} ${b}`, product, `${a} ${TIMES} ${b} = ${product}`, "tables", shape, difficulty);
}

function divisionQuestion(difficulty: Difficulty, lastShape: string | null, random: () => number): MathsQuestion | null {
  const shapes = difficulty === "easy"
    ? ["div", "miss-divisor", "miss-dividend"]
    : difficulty === "medium"
      ? ["div", "miss-divisor", "miss-dividend"]
      : ["div", "div-hi", "miss-divisor", "miss-dividend"];
  const shape = pickShape(shapes, lastShape, random);
  let divisor: number;
  let quotient: number;
  if (difficulty === "easy") {
    divisor = randInt(random, 2, 12);
    quotient = randInt(random, 1, 13);
  } else if (difficulty === "medium") {
    divisor = randInt(random, 2, 12);
    quotient = randInt(random, 2, 15);
  } else if (shape === "div-hi") {
    divisor = randInt(random, 6, 20);
    quotient = randInt(random, 6, 20);
  } else {
    divisor = randInt(random, 3, 16);
    quotient = randInt(random, 4, 18);
  }
  const total = divisor * quotient;
  if (shape === "miss-divisor") {
    return question(`${total} ${DIVIDE} ? = ${quotient}`, divisor, `${total} ${DIVIDE} ${quotient} = ${divisor}`, "division", shape, difficulty);
  }
  if (shape === "miss-dividend") {
    return question(`? ${DIVIDE} ${divisor} = ${quotient}`, total, `${divisor} ${TIMES} ${quotient} = ${total}`, "division", shape, difficulty);
  }
  return question(`${total} ${DIVIDE} ${divisor}`, quotient, `${total} ${DIVIDE} ${divisor} = ${quotient}`, "division", shape, difficulty);
}

function bodmasQuestion(difficulty: Difficulty, lastShape: string | null, random: () => number): MathsQuestion | null {
  const shapes = difficulty === "easy" ? [...EASY_BODMAS] : difficulty === "medium" ? [...MEDIUM_BODMAS] : [...HARD_BODMAS];
  for (let attempt = 0; attempt < 24; attempt++) {
    const shape = pickShape(shapes, lastShape, random);
    const built = difficulty === "easy"
      ? easyBodmas(shape, difficulty, random)
      : difficulty === "medium"
        ? mediumBodmas(shape, difficulty, random)
        : hardBodmas(shape, difficulty, random);
    if (built) return built;
  }
  return null;
}

export function generateMathsQuestion(
  difficulty: Difficulty,
  topic: MathsTopic,
  used: string[],
  lastShape: string | null,
  random: () => number = Math.random,
  prefer?: (id: string) => number,
): MathsQuestion | null {
  const candidates: MathsQuestion[] = [];
  const mix = topic === "mix" || topic === "mixed";
  for (let attempt = 0; attempt < 80; attempt++) {
    const built = mix
      ? mixQuestion(difficulty, lastShape, random, () => bodmasQuestion(difficulty, null, random))
      : topic === "bodmas"
        ? bodmasQuestion(difficulty, lastShape, random)
        : topic === "addsub"
          ? addSubQuestion(difficulty, lastShape, random)
          : topic === "tables"
            ? tablesQuestion(difficulty, lastShape, random)
            : divisionQuestion(difficulty, lastShape, random);
    if (!built || used.includes(built.id)) continue;
    if (!prefer) return built;
    candidates.push(built);
    if (prefer(built.id) === 0 && candidates.length >= 8) break;
  }
  if (candidates.length === 0) return null;
  if (!prefer) return candidates[0] ?? null;
  candidates.sort((a, b) => prefer(a.id) - prefer(b.id));
  const best = prefer(candidates[0]!.id);
  const tied = candidates.filter((item) => prefer(item.id) === best);
  return tied[Math.floor(random() * tied.length)] ?? candidates[0]!;
}

export function spokenMathsPrompt(prompt: string): string {
  if (/[A-Za-z£%]/.test(prompt)) return prompt.replace(/\?/g, "what number");
  return prompt
    .replace(/²/g, " squared")
    .replace(/×/g, " times ")
    .replace(/÷/g, " divided by ")
    .replace(/−/g, " minus ")
    .replace(/\+/g, " plus ")
    .replace(/=/g, " equals ")
    .replace(/\?/g, " what number ")
    .replace(/[()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function topicLabel(topic: MathsTopic): string {
  return MATHS_TOPICS.find((entry) => entry.id === topic)?.label ?? topic;
}
