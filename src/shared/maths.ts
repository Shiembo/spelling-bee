import type { Difficulty } from "./constants.js";

export type GameId = "spelling" | "maths";
export type MathsTopic = "bodmas" | "mixed" | "addsub" | "tables" | "division";

export const MATHS_TOPICS: { id: MathsTopic; label: string }[] = [
  { id: "bodmas", label: "BODMAS" },
  { id: "mixed", label: "Mixed" },
  { id: "addsub", label: "Adding and taking away" },
  { id: "tables", label: "Times tables" },
  { id: "division", label: "Division" },
];

export const MATHS_DIFFICULTY_HINTS: Record<Difficulty, string> = {
  easy: "Two steps, small numbers",
  medium: "Brackets and three steps",
  hard: "Brackets, division and squares",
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
  return value === "spelling" || value === "maths";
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
  "square-sub-bracket-div",
  "square-add-bracket-div",
  "bracket-div-add-square",
  "square-sub-mul-div",
  "bracket-square-div-add",
  "mul-sub-square-div",
  "bracket-add-square-div",
  "square-bracket-sub-div",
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
  if (shape === "square-sub-bracket-div") {
    const a = randInt(random, 3, 9);
    const square = a * a;
    const d = randInt(random, 2, 5);
    const q = randInt(random, 2, 6);
    const sum = d * q;
    if (square < q) return null;
    const b = randInt(random, 2, sum - 2);
    const c = sum - b;
    if (c < 1) return null;
    return question(
      `${a}² ${MINUS} (${b} + ${c}) ${DIVIDE} ${d}`,
      square - q,
      `${a}² = ${square}, ${b} + ${c} = ${sum}, ${sum} ${DIVIDE} ${d} = ${q}, then ${square} ${MINUS} ${q} = ${square - q}`,
      "bodmas",
      shape,
      difficulty,
    );
  }
  if (shape === "square-add-bracket-div") {
    const a = randInt(random, 2, 8);
    const square = a * a;
    const d = randInt(random, 2, 5);
    const q = randInt(random, 2, 6);
    const inner = d * q;
    const c = randInt(random, 1, inner - 1);
    const b = inner + c;
    return question(
      `${a}² + (${b} ${MINUS} ${c}) ${DIVIDE} ${d}`,
      square + q,
      `${a}² = ${square}, ${b} ${MINUS} ${c} = ${inner}, ${inner} ${DIVIDE} ${d} = ${q}, then ${square} + ${q} = ${square + q}`,
      "bodmas",
      shape,
      difficulty,
    );
  }
  if (shape === "bracket-div-add-square") {
    const c = randInt(random, 2, 5);
    const q = randInt(random, 2, 8);
    const sum = c * q;
    const a = randInt(random, 2, sum - 2);
    const b = sum - a;
    if (b < 1) return null;
    const d = randInt(random, 2, 9);
    const square = d * d;
    return question(
      `(${a} + ${b}) ${DIVIDE} ${c} + ${d}²`,
      q + square,
      `${a} + ${b} = ${sum}, ${sum} ${DIVIDE} ${c} = ${q}, ${d}² = ${square}, then ${q} + ${square} = ${q + square}`,
      "bodmas",
      shape,
      difficulty,
    );
  }
  if (shape === "square-sub-mul-div") {
    const a = randInt(random, 4, 10);
    const square = a * a;
    const d = randInt(random, 2, 4);
    const c = randInt(random, 2, 4);
    const b = d * randInt(random, 2, 4);
    const product = b * c;
    if (product % d !== 0) return null;
    const q = product / d;
    if (square < q) return null;
    return question(
      `${a}² ${MINUS} (${b} ${TIMES} ${c}) ${DIVIDE} ${d}`,
      square - q,
      `${a}² = ${square}, ${b} ${TIMES} ${c} = ${product}, ${product} ${DIVIDE} ${d} = ${q}, then ${square} ${MINUS} ${q} = ${square - q}`,
      "bodmas",
      shape,
      difficulty,
    );
  }
  if (shape === "bracket-square-div-add") {
    const a = randInt(random, 4, 9);
    const square = a * a;
    const b = randInt(random, 1, Math.min(12, square - 4));
    const inner = square - b;
    const divisors = [2, 3, 4, 5, 6].filter((value) => inner % value === 0 && inner / value >= 2);
    if (!divisors.length) return null;
    const c = pick(random, divisors);
    const q = inner / c;
    const d = randInt(random, 1, 9);
    return question(
      `(${a}² ${MINUS} ${b}) ${DIVIDE} ${c} + ${d}`,
      q + d,
      `${a}² = ${square}, ${square} ${MINUS} ${b} = ${inner}, ${inner} ${DIVIDE} ${c} = ${q}, then ${q} + ${d} = ${q + d}`,
      "bodmas",
      shape,
      difficulty,
    );
  }
  if (shape === "mul-sub-square-div") {
    const a = randInt(random, 3, 8);
    const b = randInt(random, 3, 8);
    const product = a * b;
    const c = randInt(random, 2, 6);
    const square = c * c;
    const divisors = [2, 3, 4].filter((value) => square % value === 0);
    if (!divisors.length) return null;
    const d = pick(random, divisors);
    const q = square / d;
    if (product < q) return null;
    return question(
      `${a} ${TIMES} ${b} ${MINUS} ${c}² ${DIVIDE} ${d}`,
      product - q,
      `${a} ${TIMES} ${b} = ${product}, ${c}² = ${square}, ${square} ${DIVIDE} ${d} = ${q}, then ${product} ${MINUS} ${q} = ${product - q}`,
      "bodmas",
      shape,
      difficulty,
    );
  }
  if (shape === "bracket-add-square-div") {
    const c = randInt(random, 2, 8);
    const square = c * c;
    const d = randInt(random, 2, 4);
    if (square % d !== 0) return null;
    const q = square / d;
    const a = randInt(random, 4, 12);
    const b = randInt(random, 3, 12);
    return question(
      `(${a} + ${b}) + ${c}² ${DIVIDE} ${d}`,
      a + b + q,
      `${a} + ${b} = ${a + b}, ${c}² = ${square}, ${square} ${DIVIDE} ${d} = ${q}, then ${a + b} + ${q} = ${a + b + q}`,
      "bodmas",
      shape,
      difficulty,
    );
  }
  const a = randInt(random, 3, 8);
  const square = a * a;
  const c = randInt(random, 1, 5);
  const b = c + randInt(random, 2, 6);
  const inner = b - c;
  const divisors = [2, 3, 4].filter((value) => inner % value === 0);
  const d = divisors.length ? pick(random, divisors) : 1;
  if (d === 1 || inner % d !== 0) return null;
  const q = inner / d;
  if (square < q) return null;
  return question(
    `${a}² ${MINUS} (${b} ${MINUS} ${c}) ${DIVIDE} ${d}`,
    square - q,
    `${a}² = ${square}, ${b} ${MINUS} ${c} = ${inner}, ${inner} ${DIVIDE} ${d} = ${q}, then ${square} ${MINUS} ${q} = ${square - q}`,
    "bodmas",
    shape,
    difficulty,
  );
}

function addSubQuestion(difficulty: Difficulty, lastShape: string | null, random: () => number): MathsQuestion | null {
  const shapes = difficulty === "easy" ? ["add", "sub"] : difficulty === "medium" ? ["add2", "sub2"] : ["add-add", "add-sub", "sub-add"];
  const shape = pickShape(shapes, lastShape, random);
  if (shape === "add") {
    const a = randInt(random, 2, 12);
    const b = randInt(random, 2, 12);
    return question(`${a} + ${b}`, a + b, `${a} + ${b} = ${a + b}`, "addsub", shape, difficulty);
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
  const shapes = difficulty === "hard" ? ["table", "table-hi"] : ["table"];
  const shape = pickShape(shapes, lastShape, random);
  let a: number;
  let b: number;
  if (difficulty === "easy") {
    a = pick(random, [2, 3, 4, 5, 10]);
    b = randInt(random, 1, 10);
  } else if (difficulty === "medium") {
    a = randInt(random, 2, 12);
    b = randInt(random, 2, 12);
  } else if (shape === "table-hi") {
    a = randInt(random, 8, 12);
    b = randInt(random, 8, 12);
  } else {
    a = randInt(random, 6, 12);
    b = randInt(random, 3, 12);
  }
  return question(`${a} ${TIMES} ${b}`, a * b, `${a} ${TIMES} ${b} = ${a * b}`, "tables", shape, difficulty);
}

function divisionQuestion(difficulty: Difficulty, lastShape: string | null, random: () => number): MathsQuestion | null {
  const shapes = difficulty === "hard" ? ["div", "div-hi"] : ["div"];
  const shape = pickShape(shapes, lastShape, random);
  let divisor: number;
  let quotient: number;
  if (difficulty === "easy") {
    divisor = randInt(random, 2, 10);
    quotient = randInt(random, 1, 10);
  } else if (difficulty === "medium") {
    divisor = randInt(random, 2, 12);
    quotient = randInt(random, 2, 12);
  } else if (shape === "div-hi") {
    divisor = randInt(random, 6, 12);
    quotient = randInt(random, 6, 12);
  } else {
    divisor = randInt(random, 3, 12);
    quotient = randInt(random, 4, 12);
  }
  const total = divisor * quotient;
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

function mixedTopic(random: () => number): MathsTopic {
  const roll = random();
  if (roll < 0.4) return "bodmas";
  if (roll < 0.6) return "addsub";
  if (roll < 0.8) return "tables";
  return "division";
}

export function generateMathsQuestion(
  difficulty: Difficulty,
  topic: MathsTopic,
  used: string[],
  lastShape: string | null,
  random: () => number = Math.random,
): MathsQuestion | null {
  for (let attempt = 0; attempt < 80; attempt++) {
    const chosen = topic === "mixed" ? mixedTopic(random) : topic;
    const built = chosen === "bodmas"
      ? bodmasQuestion(difficulty, lastShape, random)
      : chosen === "addsub"
        ? addSubQuestion(difficulty, lastShape, random)
        : chosen === "tables"
          ? tablesQuestion(difficulty, lastShape, random)
          : divisionQuestion(difficulty, lastShape, random);
    if (built && !used.includes(built.id)) return built;
  }
  return null;
}

export function topicLabel(topic: MathsTopic): string {
  return MATHS_TOPICS.find((entry) => entry.id === topic)?.label ?? topic;
}
