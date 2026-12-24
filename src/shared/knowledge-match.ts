import type { KnowledgeQuestion } from "./knowledge.js";

const NUMBER_WORDS: Record<string, string> = {
  zero: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9",
  ten: "10", eleven: "11", twelve: "12", thirteen: "13", fourteen: "14", fifteen: "15", sixteen: "16",
  seventeen: "17", eighteen: "18", nineteen: "19", twenty: "20", thirty: "30", forty: "40", fifty: "50",
  sixty: "60", seventy: "70", eighty: "80", ninety: "90", hundred: "100", thousand: "1000",
};

const SPELLING_PAIRS: [string, string][] = [
  ["colour", "color"], ["favour", "favor"], ["honour", "honor"], ["behaviour", "behavior"],
  ["centre", "center"], ["metre", "meter"], ["litre", "liter"], ["theatre", "theater"],
  ["grey", "gray"], ["sulphur", "sulfur"], ["aluminium", "aluminum"], ["defence", "defense"],
  ["practise", "practice"], ["organise", "organize"], ["organised", "organized"],
];

export function normalizeKnowledge(value: string): string {
  let text = value.normalize("NFKC").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  text = text.replace(/[^\p{L}\p{N}@]+/gu, " ").trim().replace(/\s+/g, " ");
  text = text.replace(/^(the|a|an) /, "");
  const words = text.split(" ").filter(Boolean).map((word) => NUMBER_WORDS[word] ?? word);
  return words.join(" ");
}

function spellingForms(value: string): string[] {
  const forms = new Set([value]);
  for (const [british, american] of SPELLING_PAIRS) {
    for (const form of [...forms]) {
      if (form.includes(british)) forms.add(form.replaceAll(british, american));
      if (form.includes(american)) forms.add(form.replaceAll(american, british));
    }
  }
  return [...forms];
}

function editDistance(a: string, b: string): number {
  const rows = a.length + 1;
  const cols = b.length + 1;
  const dp = Array.from({ length: rows }, () => Array<number>(cols).fill(0));
  for (let i = 0; i < rows; i++) dp[i]![0] = i;
  for (let j = 0; j < cols; j++) dp[0]![j] = j;
  for (let i = 1; i < rows; i++) {
    for (let j = 1; j < cols; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i]![j] = Math.min(dp[i - 1]![j]! + 1, dp[i]![j - 1]! + 1, dp[i - 1]![j - 1]! + cost);
    }
  }
  return dp[a.length]![b.length]!;
}

function typoLimit(answer: string): number {
  if (answer.length >= 9) return 2;
  if (answer.length >= 5) return 1;
  return 0;
}

function looksStrict(answer: string, strict: boolean): boolean {
  if (strict) return true;
  const compact = answer.replace(/\s+/g, "");
  if (compact.length <= 4) return true;
  if (/^\d+$/.test(compact)) return true;
  if (/^(1[0-9]{3}|20[0-9]{2})$/.test(compact)) return true;
  if (/[=+*/^]/.test(answer)) return true;
  if (!/[a-z]/.test(answer)) return true;
  return false;
}

function formsOf(question: KnowledgeQuestion): string[] {
  const raw = [question.answer, ...question.accept].map(normalizeKnowledge).filter(Boolean);
  return [...new Set(raw.flatMap(spellingForms))];
}

function otherAnswers(question: KnowledgeQuestion, bank: KnowledgeQuestion[]): string[] {
  const mine = new Set(formsOf(question));
  const others: string[] = [];
  for (const entry of bank) {
    if (entry.subject !== question.subject || entry.id === question.id) continue;
    for (const form of formsOf(entry)) {
      if (!mine.has(form)) others.push(form);
    }
  }
  return others;
}

function prefixClash(attempt: string, answer: string): boolean {
  if (attempt === answer) return false;
  return answer.startsWith(attempt) || attempt.startsWith(answer);
}

export function knowledgeMatches(attempt: string, question: KnowledgeQuestion, bank: KnowledgeQuestion[]): boolean {
  const given = normalizeKnowledge(attempt);
  if (!given) return false;
  const accepted = formsOf(question);
  if (accepted.includes(given)) return true;
  const others = otherAnswers(question, bank);
  if (others.includes(given)) return false;
  if (looksStrict(normalizeKnowledge(question.answer), question.strict)) return false;
  const limit = typoLimit(normalizeKnowledge(question.answer));
  if (limit === 0) return false;
  for (const form of accepted) {
    if (prefixClash(given, form)) continue;
    if (given[0] !== form[0] && !given.includes(" ") && !form.includes(" ")) continue;
    if (editDistance(given, form) > limit) continue;
    const closerToOther = others.some((other) => editDistance(given, other) <= editDistance(given, form));
    if (closerToOther) continue;
    return true;
  }
  return false;
}
