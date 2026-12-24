import type { Difficulty } from "./constants.js";

export const KNOWLEDGE_SUBJECTS = [
  { id: "biology", label: "Biology" },
  { id: "chemistry", label: "Chemistry" },
  { id: "physics", label: "Physics" },
  { id: "geography", label: "Geography" },
  { id: "computer-science", label: "Computer science" },
  { id: "world-history", label: "World history" },
  { id: "african-history", label: "African history" },
  { id: "nigeria", label: "Nigeria" },
  { id: "cameroon", label: "Cameroon" },
  { id: "british-history", label: "British history" },
] as const;

export type KnowledgeSubject = (typeof KNOWLEDGE_SUBJECTS)[number]["id"];
export type KnowledgePick = KnowledgeSubject | "mix";

export interface KnowledgeQuestion {
  id: string;
  subject: KnowledgeSubject;
  level: Difficulty;
  question: string;
  answer: string;
  accept: string[];
  strict: boolean;
  fact: string;
  source: string;
}

export const KNOWLEDGE_HINTS: Record<Difficulty, string> = {
  easy: "Well-known facts",
  medium: "A bit more detail",
  hard: "Harder facts, still one answer",
};

export function isKnowledgeSubject(value: string | undefined): value is KnowledgeSubject {
  return KNOWLEDGE_SUBJECTS.some((subject) => subject.id === value);
}

export function isKnowledgePick(value: string | undefined): value is KnowledgePick {
  return value === "mix" || isKnowledgeSubject(value);
}

export function subjectLabel(id: string): string {
  if (id === "mix") return "Mix it up";
  return KNOWLEDGE_SUBJECTS.find((subject) => subject.id === id)?.label ?? id;
}

export function knowledgeWindowMs(difficulty: Difficulty): number {
  if (difficulty === "easy") return 40_000;
  if (difficulty === "hard") return 30_000;
  return 35_000;
}

export function hintFits(answer: string, strict: boolean): boolean {
  if (strict) return false;
  const trimmed = answer.trim();
  if (trimmed.length < 4) return false;
  if (/^\d+$/.test(trimmed)) return false;
  if (/[0-9=+/]/.test(trimmed) && !/[A-Za-z]/.test(trimmed)) return false;
  return /^[\p{L}][\p{L} .'-]*$/u.test(trimmed);
}

function text(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.trim();
  return cleaned ? cleaned : null;
}

export function validateKnowledgeFile(raw: unknown, fileSubject: string): { questions: KnowledgeQuestion[]; errors: string[] } {
  const errors: string[] = [];
  if (!Array.isArray(raw)) return { questions: [], errors: [`${fileSubject} is not a list`] };
  const questions: KnowledgeQuestion[] = [];
  const ids = new Set<string>();
  const prompts = new Set<string>();
  raw.forEach((entry, index) => {
    if (!entry || typeof entry !== "object") {
      errors.push(`${fileSubject}[${index}] is not an object`);
      return;
    }
    const item = entry as Record<string, unknown>;
    const id = text(item.id);
    const subject = text(item.subject);
    const level = text(item.level);
    const question = text(item.question);
    const answer = text(item.answer);
    const fact = text(item.fact);
    const source = text(item.source);
    const accept = Array.isArray(item.accept) ? item.accept : null;
    if (!id || !subject || !level || !question || !answer || !fact || !source || !accept) {
      errors.push(`${fileSubject}[${index}] has an empty field`);
      return;
    }
    if (subject !== fileSubject || !isKnowledgeSubject(subject)) errors.push(`${id} has the wrong subject`);
    if (level !== "easy" && level !== "medium" && level !== "hard") errors.push(`${id} has a bad level`);
    if (typeof item.strict !== "boolean") errors.push(`${id} needs strict true or false`);
    if (accept.some((value) => typeof value !== "string" || !value.trim())) errors.push(`${id} has an empty accept entry`);
    if (ids.has(id)) errors.push(`duplicate id ${id}`);
    const promptKey = question.toLowerCase();
    if (prompts.has(promptKey)) errors.push(`duplicate question ${id}`);
    ids.add(id);
    prompts.add(promptKey);
    if (errors.some((error) => error.includes(id))) return;
    questions.push({
      id,
      subject: subject as KnowledgeSubject,
      level: level as Difficulty,
      question,
      answer,
      accept: accept.map((value) => String(value).trim()),
      strict: Boolean(item.strict),
      fact,
      source,
    });
  });
  return { questions, errors };
}

export function availableSubjects(bank: KnowledgeQuestion[]): { id: KnowledgeSubject; label: string }[] {
  const present = new Set(bank.map((question) => question.subject));
  return KNOWLEDGE_SUBJECTS.filter((subject) => present.has(subject.id)).map((subject) => ({ id: subject.id, label: subject.label }));
}
