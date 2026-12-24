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

export function evaluatePrompt(prompt: string): number {
  const value = new Parser(tokenize(prompt)).parse();
  if (!Number.isInteger(value) || value < 0) throw new Error(`Answer ${value} is not a whole number`);
  return value;
}

export function workingEndsWith(working: string, answer: number): boolean {
  return working.trim().endsWith(`= ${answer}`);
}
