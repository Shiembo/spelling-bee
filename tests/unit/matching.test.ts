import { describe, expect, it } from "vitest";
import { answersMatch, editDistance, markAttempt, normalizeAnswer, spellingLine } from "../../src/shared/matching";

describe("answer matching", () => {
  it("ignores case and surrounding spaces", () => {
    expect(answersMatch("  Rabbit ", "rabbit")).toBe(true);
    expect(normalizeAnswer("  Ice   Cream ")).toBe("ice cream");
  });

  it("accepts listed American variants", () => {
    expect(answersMatch("color", "colour", ["color"])).toBe(true);
    expect(answersMatch("colour", "colour", ["color"])).toBe(true);
    expect(answersMatch("kolor", "colour", ["color"])).toBe(false);
  });

  it("marks an American spelling as fully correct", () => {
    const marks = markAttempt("color", "colour", ["color"]);
    expect(marks.every((mark) => mark.mark === "ok")).toBe(true);
    expect(marks.map((mark) => mark.char).join("")).toBe("color");
    expect(spellingLine("colour", ["color"])).toBe("colour, also color");
  });

  it("rejects empty and partial answers", () => {
    expect(answersMatch("   ", "cat")).toBe(false);
    expect(answersMatch("ca", "cat")).toBe(false);
  });

  it("marks wrong, extra and missing letters", () => {
    const marks = markAttempt("rhytm", "rhythm");
    expect(marks.some((mark) => mark.mark !== "ok")).toBe(true);
    expect(editDistance("rhytm", "rhythm")).toBe(1);
  });
});
