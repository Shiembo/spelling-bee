import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { validateKnowledgeFile, type KnowledgeQuestion } from "../../src/shared/knowledge";
import { knowledgeMatches, normalizeKnowledge } from "../../src/shared/knowledge-match";
import { loadKnowledgeBank } from "../../src/server/knowledge-load";

const fixtureDir = fileURLToPath(new URL("../fixtures/knowledge", import.meta.url));

function loadFixture(): KnowledgeQuestion[] {
  const questions: KnowledgeQuestion[] = [];
  for (const file of readdirSync(fixtureDir)) {
    const subject = file.replace(/\.json$/, "");
    const checked = validateKnowledgeFile(JSON.parse(readFileSync(join(fixtureDir, file), "utf8")), subject);
    expect(checked.errors, file).toEqual([]);
    questions.push(...checked.questions);
  }
  return questions;
}

function question(bank: KnowledgeQuestion[], id: string): KnowledgeQuestion {
  return bank.find((entry) => entry.id === id)!;
}

describe("knowledge files", () => {
  it("loads every finished subject file", () => {
    const loaded = loadKnowledgeBank(fileURLToPath(new URL("../..", import.meta.url)), true);
    expect(loaded.errors).toEqual([]);
    expect(loaded.questions).toHaveLength(900);
    expect(new Set(loaded.questions.map((entry) => entry.subject)).size).toBe(10);
  });

  it("validates every real subject file", () => {
    const dir = join(fileURLToPath(new URL("../..", import.meta.url)), "data", "knowledge");
    const files = readdirSync(dir).filter((name) => name.endsWith(".json"));
    expect(files).toHaveLength(10);
    for (const file of files) {
      const subject = file.replace(/\.json$/, "");
      const raw = JSON.parse(readFileSync(join(dir, file), "utf8")) as unknown[];
      expect(raw, file).toHaveLength(90);
      const checked = validateKnowledgeFile(raw, subject);
      expect(checked.errors, file).toEqual([]);
    }
  });
});

describe("knowledge judging", () => {
  const bank = loadFixture();

  it("ignores capitals, accents, punctuation, spaces and a leading article", () => {
    const capital = question(bank, "cameroon-001");
    expect(knowledgeMatches("  the YAOUNDÉ! ", capital, bank)).toBe(true);
    expect(knowledgeMatches("yaounde", capital, bank)).toBe(true);
    expect(normalizeKnowledge("The Atlantic")).toBe("atlantic");
  });

  it("accepts British and American spellings and number words", () => {
    const colour = question(bank, "nigeria-009");
    expect(knowledgeMatches("Green", colour, bank)).toBe(true);
    const languages = question(bank, "cameroon-003");
    expect(knowledgeMatches("two", languages, bank)).toBe(true);
    expect(knowledgeMatches("2", languages, bank)).toBe(true);
    expect(knowledgeMatches("3", languages, bank)).toBe(false);
  });

  it("allows a small typo in a longer word", () => {
    const city = question(bank, "cameroon-004");
    expect(knowledgeMatches("Doula", city, bank)).toBe(true);
  });

  it("does not let a near miss count as a different real answer", () => {
    const nigeria = question(bank, "nigeria-002");
    const niger = question(bank, "nigeria-003");
    const zambia = question(bank, "nigeria-005");
    const gambia = question(bank, "nigeria-006");
    const mali = question(bank, "nigeria-007");
    const malawi = question(bank, "nigeria-008");
    expect(knowledgeMatches("Niger", nigeria, bank)).toBe(false);
    expect(knowledgeMatches("Nigeria", niger, bank)).toBe(false);
    expect(knowledgeMatches("Gambia", zambia, bank)).toBe(false);
    expect(knowledgeMatches("Zambia", gambia, bank)).toBe(false);
    expect(knowledgeMatches("Mali", malawi, bank)).toBe(false);
    expect(knowledgeMatches("Malawi", mali, bank)).toBe(false);
  });

  it("gives no typo room for strict, short, year or number answers", () => {
    const year = question(bank, "cameroon-006");
    expect(knowledgeMatches("1960", year, bank)).toBe(true);
    expect(knowledgeMatches("1961", year, bank)).toBe(false);
    const languages = question(bank, "cameroon-003");
    expect(knowledgeMatches("too", languages, bank)).toBe(false);
  });

  it("rejects every other answer in the same subject", () => {
    for (const entry of bank) {
      for (const other of bank) {
        if (other.subject !== entry.subject || other.id === entry.id) continue;
        expect(knowledgeMatches(other.answer, entry, bank), `${other.answer} for ${entry.id}`).toBe(false);
      }
    }
  });

  it("keeps symbol answers and does not let a bare letter stand for a formula", () => {
    const root = fileURLToPath(new URL("../..", import.meta.url));
    const loaded = loadKnowledgeBank(root, false);
    const ozone = loaded.questions.find((entry) => entry.id === "chemistry-069");
    const ohm = loaded.questions.find((entry) => entry.id === "physics-030");
    const at = loaded.questions.find((entry) => entry.id === "computer-science-028");
    expect(ozone && ohm && at).toBeTruthy();
    expect(knowledgeMatches("O3", ozone!, loaded.questions)).toBe(true);
    expect(knowledgeMatches("O₃", ozone!, loaded.questions)).toBe(true);
    expect(knowledgeMatches("O", ozone!, loaded.questions)).toBe(false);
    expect(knowledgeMatches("Ω", ohm!, loaded.questions)).toBe(true);
    expect(knowledgeMatches("@", at!, loaded.questions)).toBe(true);
  });

  it("accepts each real answer and rejects a different answer from the same subject", () => {
    const loaded = loadKnowledgeBank(fileURLToPath(new URL("../..", import.meta.url)), false);
    expect(loaded.errors).toEqual([]);
    for (const entry of loaded.questions) {
      expect(knowledgeMatches(entry.answer, entry, loaded.questions), entry.id).toBe(true);
      for (const extra of entry.accept) expect(knowledgeMatches(extra, entry, loaded.questions), `${entry.id} ${extra}`).toBe(true);
      const mine = new Set([entry.answer, ...entry.accept].map((value) => normalizeKnowledge(value)));
      for (const other of loaded.questions) {
        if (other.subject !== entry.subject || other.id === entry.id) continue;
        if (mine.has(normalizeKnowledge(other.answer))) continue;
        expect(knowledgeMatches(other.answer, entry, loaded.questions), `${other.answer} for ${entry.id}`).toBe(false);
      }
    }
  }, 90_000);
});
