import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { KNOWLEDGE_SUBJECTS, validateKnowledgeFile, type KnowledgeQuestion } from "../shared/knowledge.js";

export function loadKnowledgeBank(root: string, testMode: boolean): { questions: KnowledgeQuestion[]; errors: string[] } {
  const dataDir = join(root, "data", "knowledge");
  const fixtureDir = join(root, "tests", "fixtures", "knowledge");
  const dataReady = existsSync(dataDir) && readdirSync(dataDir).some((name) => name.endsWith(".json"));
  const dirs = dataReady ? [dataDir] : testMode ? [fixtureDir] : [dataDir];
  const questions: KnowledgeQuestion[] = [];
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    const files = readdirSync(dir).filter((name) => name.endsWith(".json"));
    for (const file of files) {
      const subject = file.replace(/\.json$/, "");
      if (!KNOWLEDGE_SUBJECTS.some((entry) => entry.id === subject)) {
        errors.push(`unknown subject file ${file}`);
        continue;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(readFileSync(join(dir, file), "utf8"));
      } catch {
        errors.push(`${file} is not valid JSON`);
        continue;
      }
      const checked = validateKnowledgeFile(parsed, subject);
      errors.push(...checked.errors);
      for (const question of checked.questions) {
        if (ids.has(question.id)) errors.push(`duplicate id ${question.id}`);
        ids.add(question.id);
        questions.push(question);
      }
    }
  }
  return { questions: errors.length && !testMode ? questions : questions, errors };
}
