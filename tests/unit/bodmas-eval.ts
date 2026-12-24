/** Independent BODMAS evaluator for tests. Does not import the generator. */

type Token =
  | { kind: "num"; value: number }
  | { kind: "op"; value: "+" | "-" | "*" | "/" }
  | { kind: "square" }
  | { kind: "lparen" }
  | { kind: "rparen" };

function tokenize(source: string): Token[] {
  const text = source.replace(/\s+/g, "");
  const tokens: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const char = text[i]!;
    if (char >= "0" && char <= "9") {
      let raw = char;
      i += 1;
      while (i < text.length && text[i]! >= "0" && text[i]! <= "9") {
        raw += text[i];
        i += 1;
      }
      tokens.push({ kind: "num", value: Number(raw) });
      continue;
    }
    if (char === "+") tokens.push({ kind: "op", value: "+" });
    else if (char === "−" || char === "-") tokens.push({ kind: "op", value: "-" });
    else if (char === "×" || char === "*") tokens.push({ kind: "op", value: "*" });
    else if (char === "÷" || char === "/") tokens.push({ kind: "op", value: "/" });
    else if (char === "²") tokens.push({ kind: "square" });
    else if (char === "(") tokens.push({ kind: "lparen" });
    else if (char === ")") tokens.push({ kind: "rparen" });
    else throw new Error(`Unexpected character ${char} in ${source}`);
    i += 1;
  }
  return tokens;
}

class Parser {
  index = 0;
  constructor(private tokens: Token[]) {}

  peek(): Token | undefined {
    return this.tokens[this.index];
  }

  eat(): Token {
    const token = this.tokens[this.index];
    if (!token) throw new Error("Unexpected end of expression");
    this.index += 1;
    return token;
  }

  parse(): number {
    const value = this.expression();
    if (this.index !== this.tokens.length) throw new Error("Trailing tokens");
    return value;
  }

  expression(): number {
    let value = this.term();
    while (this.peek()?.kind === "op") {
      const op = this.peek() as Extract<Token, { kind: "op" }>;
      if (op.value !== "+" && op.value !== "-") break;
      this.eat();
      const right = this.term();
      value = op.value === "+" ? value + right : value - right;
    }
    return value;
  }

  term(): number {
    let value = this.factor();
    while (this.peek()?.kind === "op") {
      const op = this.peek() as Extract<Token, { kind: "op" }>;
      if (op.value !== "*" && op.value !== "/") break;
      this.eat();
      const right = this.factor();
      if (op.value === "*") value *= right;
      else {
        if (right === 0 || value % right !== 0) throw new Error("Division is not exact");
        value /= right;
      }
    }
    return value;
  }

  factor(): number {
    let value = this.primary();
    while (this.peek()?.kind === "square") {
      this.eat();
      value *= value;
    }
    return value;
  }

  primary(): number {
    const token = this.eat();
    if (token.kind === "num") return token.value;
    if (token.kind === "lparen") {
      const value = this.expression();
      const close = this.eat();
      if (close.kind !== "rparen") throw new Error("Missing closing bracket");
      return value;
    }
    throw new Error("Expected a number or bracket");
  }
}

function evaluateExpression(prompt: string): number {
  const value = new Parser(tokenize(prompt)).parse();
  if (!Number.isInteger(value) || value < 0) throw new Error(`Answer ${value} is not a whole number`);
  return value;
}

function whole(value: number, prompt: string): number {
  if (!Number.isInteger(value) || value < 0) throw new Error(`Answer ${value} is not a whole number for ${prompt}`);
  return value;
}

function evaluateWordProblem(prompt: string): number | null {
  let match = prompt.match(/^(\d+) \+ (\d+)$/);
  if (match) return Number(match[1]) + Number(match[2]);
  match = prompt.match(/^(\d+) \+ (\d+) \+ (\d+)$/);
  if (match) return Number(match[1]) + Number(match[2]) + Number(match[3]);
  match = prompt.match(/^(\d+) − (\d+)$/);
  if (match) return Number(match[1]) - Number(match[2]);
  match = prompt.match(/^(\d+) − (\d+) \+ (\d+)$/);
  if (match) return Number(match[1]) - Number(match[2]) + Number(match[3]);
  match = prompt.match(/^(\d+) × (\d+)$/);
  if (match) return Number(match[1]) * Number(match[2]);
  match = prompt.match(/^(\d+) shared by (\d+)$/);
  if (match) return Number(match[1]) / Number(match[2]);
  match = prompt.match(/^Double (\d+)$/);
  if (match) return Number(match[1]) * 2;
  match = prompt.match(/^Half of (\d+)$/);
  if (match) return Number(match[1]) / 2;
  match = prompt.match(/^A quarter of (\d+)$/);
  if (match) return Number(match[1]) / 4;
  match = prompt.match(/^A third of (\d+)$/);
  if (match) return Number(match[1]) / 3;
  match = prompt.match(/^(\d+)% of (\d+)$/);
  if (match) return (Number(match[1]) * Number(match[2])) / 100;
  match = prompt.match(/^£(\d+) change, cost £(\d+)$/);
  if (match) return Number(match[1]) - Number(match[2]);
  match = prompt.match(/^£(\d+) change, costs £(\d+) and £(\d+)$/);
  if (match) return Number(match[1]) - Number(match[2]) - Number(match[3]);
  match = prompt.match(/^Minutes from (\d+):(\d+) to (\d+):(\d+)$/);
  if (match) {
    const start = Number(match[1]) * 60 + Number(match[2]);
    const end = Number(match[3]) * 60 + Number(match[4]);
    return end - start;
  }
  match = prompt.match(/^Days in (\d+) weeks$/);
  if (match) return Number(match[1]) * 7;
  match = prompt.match(/^Weeks in (\d+) days$/);
  if (match) return Number(match[1]) / 7;
  match = prompt.match(/^Eggs in (\d+) dozen$/);
  if (match) return Number(match[1]) * 12;
  match = prompt.match(/^Legs on (\d+) (dogs|cats)$/);
  if (match) return Number(match[1]) * 4;
  match = prompt.match(/^Wheels on (\d+) bikes$/);
  if (match) return Number(match[1]) * 2;
  match = prompt.match(/^Wheels on (\d+) cars$/);
  if (match) return Number(match[1]) * 4;
  match = prompt.match(/^Eyes on (\d+) people$/);
  if (match) return Number(match[1]) * 2;
  match = prompt.match(/^Next: (\d+), (\d+), (\d+), (\d+), \?$/);
  if (match) {
    const terms = [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4])];
    const step = terms[1]! - terms[0]!;
    const arithmetic = terms.every((term, index) => index === 0 || term - terms[index - 1]! === step);
    if (arithmetic && step > 0) return terms[3]! + step;
    const ratio = terms[1]! / terms[0]!;
    const geometric = Number.isInteger(ratio) && ratio > 1 && terms.every((term, index) => index === 0 || term === terms[index - 1]! * ratio);
    if (geometric) return terms[3]! * ratio;
    throw new Error(`Pattern is not obvious: ${prompt}`);
  }
  return null;
}

function solveMissing(left: string, right: string, prompt: string): number {
  const side = left.includes("?") ? left : right;
  const known = left.includes("?") ? right : left;
  const target = evaluateExpression(known);
  const parts = side.split("?");
  if (parts.length !== 2) throw new Error(`Expected one missing number in ${prompt}`);
  const before = parts[0]!.trim();
  const after = parts[1]!.trim();
  if (!before && !after) return target;
  if (!before && after.startsWith("+")) return target - evaluateExpression(after.slice(1));
  if (!before && after.startsWith("−")) return target + evaluateExpression(after.slice(1));
  if (!before && after.startsWith("×")) return target / evaluateExpression(after.slice(1));
  if (!before && after.startsWith("÷")) return target * evaluateExpression(after.slice(1));
  if (!after && before.endsWith("+")) return target - evaluateExpression(before.slice(0, -1));
  if (!after && before.endsWith("−")) return evaluateExpression(before.slice(0, -1)) - target;
  if (!after && before.endsWith("×")) return target / evaluateExpression(before.slice(0, -1));
  if (!after && before.endsWith("÷")) return evaluateExpression(before.slice(0, -1)) / target;
  throw new Error(`Could not solve ${prompt}`);
}

export function evaluatePrompt(prompt: string): number {
  const word = evaluateWordProblem(prompt);
  if (word != null) return whole(word, prompt);
  if (!prompt.includes("=")) return evaluateExpression(prompt);
  const parts = prompt.split("=");
  if (parts.length !== 2) throw new Error(`Expected one equals sign in ${prompt}`);
  return whole(solveMissing(parts[0]!.trim(), parts[1]!.trim(), prompt), prompt);
}

export function workingEndsWith(working: string, answer: number): boolean {
  return working.trim().endsWith(`= ${answer}`);
}
