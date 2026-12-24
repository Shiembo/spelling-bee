import { describe, expect, it } from "vitest";
import { addPlayer, beginRound, buildAwards, createRoom, makePlayer, openLeaderboard, submitAnswer, tickRoom, type WordEntry } from "../../src/shared/engine";
import { playDoubleIt } from "../../src/shared/double-it";
import { beginMathRound, buildMathAwards, submitMathAnswer } from "../../src/shared/maths-engine";
import { noteWrongAttempt, spreadAwards } from "../../src/shared/awards";

const word: WordEntry = {
  id: "w1",
  word: "rabbit",
  sentence: "The rabbit hopped under the hedge.",
  accept: [],
  category: "animals",
  difficulty: "easy",
};

const timings = {
  countdownMs: 100,
  listenPadMs: 50,
  revealMs: 100,
  leaderboardMs: 100,
  preloadMs: 20,
  readyGraceMs: 500,
  submitGraceMs: 20,
  disconnectGraceMs: 50,
  finaleMs: 400,
};

function roomWith(names: string[]) {
  const now = 1_000;
  const host = makePlayer("p1", names[0]!, "t1", now);
  const room = createRoom("ABCDE", host, {
    difficulty: "easy",
    category: "animals",
    rounds: 3,
    speakerMode: "everyone",
    speakerId: null,
    teamMode: false,
    teamCount: 2,
  }, now);
  names.slice(1).forEach((name, index) => {
    addPlayer(room, makePlayer(`p${index + 2}`, name, `t${index + 2}`, now), now);
  });
  return room;
}

function play(room: ReturnType<typeof roomWith>, answers: Record<string, string>, at: number) {
  beginRound(room, word, { wordMs: 80, slowMs: 80, sentenceMs: 80 }, at, timings);
  tickRoom(room, room.answerOpensAt!, timings);
  for (const [id, text] of Object.entries(answers)) {
    submitAnswer(room, id, text, room.answerOpensAt! + (id === "p1" ? 20 : 80), timings);
  }
}

describe("funny awards", () => {
  it("gives fastest fingers, longest streak and a paid-off Double It", () => {
    const room = roomWith(["Ada", "Ben"]);
    playDoubleIt(room, "p1", 1000);
    play(room, { p1: "rabbit", p2: "zzzzzz" }, 0);
    openLeaderboard(room, 4000, timings);
    play(room, { p1: "rabbit", p2: "rabbit" }, 5000);
    const awards = buildAwards(room);
    expect(awards.some((item) => item.id === "fastest" && item.nickname === "Ada")).toBe(true);
    expect(awards.some((item) => item.id === "streak" && item.detail.includes("2"))).toBe(true);
    expect(awards.some((item) => item.id === "brave" && item.nickname === "Ada")).toBe(true);
    expect(awards.every((item) => item.detail.trim().length > 0)).toBe(true);
    expect(awards.length).toBeLessThanOrEqual(4);
  });

  it("names a comeback and a creative wrong answer, and skips empty attempts", () => {
    const room = roomWith(["Ada", "Ben", "Cara"]);
    play(room, { p1: "nope", p2: "rabbit", p3: "rabbit" }, 0);
    openLeaderboard(room, 4000, timings);
    play(room, { p1: "rabbit", p2: "nope", p3: "xxxx" }, 5000);
    openLeaderboard(room, 9000, timings);
    play(room, { p1: "rabbit", p2: "nope", p3: "yyyy" }, 10000);
    const awards = buildAwards(room);
    expect(awards.some((item) => item.id === "comeback" && item.nickname === "Ada")).toBe(true);
    const creative = awards.find((item) => item.id === "creative");
    expect(creative?.detail).toMatch(/Typed/);
    expect(creative?.detail).not.toMatch(/Typed “”/);
    const silent = room.players[0]!;
    noteWrongAttempt(silent, "rabbit", "   ", 4);
    expect(silent.furthestMiss?.attempt.trim()).toBeTruthy();
  });

  it("spreads awards across different people and never shows a blank detail", () => {
    const spread = spreadAwards([
      { id: "fastest", title: "Fastest fingers", detail: "1.0 seconds", playerId: "p1", nickname: "Ada" },
      { id: "streak", title: "Longest streak", detail: "3 in a row", playerId: "p1", nickname: "Ada" },
      { id: "brave", title: "Bravest", detail: "Paid off", playerId: "p2", nickname: "Ben" },
      { id: "creative", title: "Most creative answer", detail: "", playerId: "p3", nickname: "Cara" },
    ], 4);
    expect(spread.map((item) => item.playerId)).toEqual(["p1", "p2", "p1"]);
    expect(spread.every((item) => item.detail.trim())).toBe(true);
  });

  it("uses the same award rules for maths", () => {
    const now = 1_000;
    const host = makePlayer("p1", "Ada", "t1", now);
    const room = createRoom("MATHS", host, {
      difficulty: "easy",
      category: "all",
      rounds: 3,
      speakerMode: "everyone",
      speakerId: null,
      teamMode: false,
      teamCount: 2,
      game: "maths",
      topic: "addsub",
    }, now);
    addPlayer(room, makePlayer("p2", "Ben", "t2", now), now);
    const question = beginMathRound(room, now, timings, () => 0.3)!;
    submitMathAnswer(room, "p1", String(question.answer), now + 10, timings);
    submitMathAnswer(room, "p2", String(question.answer + 17), now + 40, timings);
    const awards = buildMathAwards(room);
    expect(awards.some((item) => item.id === "fastest")).toBe(true);
    expect(awards.some((item) => item.id === "creative" && item.detail.includes(String(question.answer + 17)))).toBe(true);
  });
});
