import { describe, expect, it } from "vitest";
import {
  addPlayer,
  beginRound,
  createRoom,
  makePlayer,
  openLeaderboard,
  resetForReplay,
  revealPayload,
  setReady,
  submitAnswer,
  tickRoom,
  type WordEntry,
} from "../../src/shared/engine";
import { playDoubleIt } from "../../src/shared/double-it";
import { requestHint } from "../../src/shared/hints";
import { beginMathRound, mathsRevealPayload, revealMathRound, submitMathAnswer } from "../../src/shared/maths-engine";
import { beginKnowledgeRound, knowledgeRevealPayload, submitKnowledgeAnswer } from "../../src/shared/knowledge-engine";
import { setTeamMode, teamStandings } from "../../src/shared/teams";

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

function roomWith(names: string[], rounds = 3) {
  const now = 1_000;
  const host = makePlayer("p1", names[0]!, "t1", now);
  const room = createRoom("ABCDE", host, {
    difficulty: "easy",
    category: "animals",
    rounds,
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

function startSpelling(room: ReturnType<typeof roomWith>, now = 0) {
  beginRound(room, word, { wordMs: 80, slowMs: 80, sentenceMs: 80 }, now, timings);
  tickRoom(room, room.answerOpensAt!, timings);
}

describe("Double It", () => {
  it("doubles a correct score and spends the card", () => {
    const plain = roomWith(["Ada"]);
    startSpelling(plain);
    submitAnswer(plain, "p1", "rabbit", plain.answerOpensAt!, timings);
    const base = plain.players[0]!.score;

    const doubled = roomWith(["Ada"]);
    expect(playDoubleIt(doubled, "p1", 1000)).toBeNull();
    startSpelling(doubled);
    submitAnswer(doubled, "p1", "rabbit", doubled.answerOpensAt!, timings);
    expect(doubled.players[0]!.score).toBe(base * 2);
    expect(doubled.players[0]!.doubleItUsed).toBe(true);
    expect(revealPayload(doubled)?.attempts[0]?.doubled).toBe(true);
    expect(revealPayload(doubled)?.attempts[0]?.doublePaid).toBe(true);
    expect(revealPayload(doubled)?.attempts[0]?.points).toBe(base * 2);
  });

  it("spends the card on a wrong answer and adds nothing", () => {
    const room = roomWith(["Ada"]);
    playDoubleIt(room, "p1", 1000);
    startSpelling(room);
    submitAnswer(room, "p1", "wrong", room.answerOpensAt!, timings);
    expect(room.players[0]!.score).toBe(0);
    expect(room.players[0]!.doubleItUsed).toBe(true);
    expect(revealPayload(room)?.attempts[0]?.doublePaid).toBe(false);
  });

  it("rejects a late tap after the question is shown, and ignores a repeat tap", () => {
    const room = roomWith(["Ada", "Ben"]);
    expect(playDoubleIt(room, "p1", 1000)).toBeNull();
    expect(playDoubleIt(room, "p1", 1001)).toBeNull();
    startSpelling(room);
    expect(playDoubleIt(room, "p2", room.answerOpensAt!)).toMatch(/Too late/);
    expect(room.players[1]!.doubleItArmed).toBe(false);
  });

  it("cannot be used on the last question", () => {
    const room = roomWith(["Ada"], 3);
    room.phase = "leaderboard";
    room.roundIndex = 2;
    expect(playDoubleIt(room, "p1", 2000)).toMatch(/last question/);
  });

  it("works with a hint, teams, reconnecting, late joiners and play again", () => {
    const room = roomWith(["Ada", "Ben"]);
    setTeamMode(room, "p1", true, 2, 1000);
    playDoubleIt(room, "p1", 1000);
    startSpelling(room);
    expect(requestHint(room, "p1", room.answerOpensAt!).hint).toBeTruthy();
    submitAnswer(room, "p1", "rabbit", room.answerOpensAt!, timings);
    submitAnswer(room, "p2", "nope", room.answerOpensAt! + 10, timings);
    const hintedPlain = Math.round((() => {
      const other = roomWith(["Cara"]);
      startSpelling(other);
      requestHint(other, "p1", other.answerOpensAt!);
      submitAnswer(other, "p1", "rabbit", other.answerOpensAt!, timings);
      return other.players[0]!.score;
    })());
    expect(room.players[0]!.score).toBe(hintedPlain * 2);
    expect(teamStandings(room).some((team) => team.score > 0)).toBe(true);

    const late = makePlayer("p3", "Cara", "t3", 10);
    addPlayer(room, late, 10);
    expect(late.waiting).toBe(true);
    expect(late.doubleItUsed).toBe(false);
    openLeaderboard(room, 5000, timings);
    expect(playDoubleIt(room, "p3", 5000)).toBeNull();
    expect(late.doubleItArmed).toBe(true);

    resetForReplay(room, 9000);
    expect(room.players.every((player) => !player.doubleItUsed && !player.doubleItArmed)).toBe(true);
    expect(playDoubleIt(room, "p1", 9000)).toBeNull();
  });

  it("doubles a maths score the same way", () => {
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
    playDoubleIt(room, "p1", now);
    const question = beginMathRound(room, now, timings, () => 0.2)!;
    submitMathAnswer(room, "p1", String(question.answer), now, timings);
    const payload = mathsRevealPayload(room)!;
    expect(payload.attempts[0]?.doubled).toBe(true);
    expect(payload.attempts[0]?.doublePaid).toBe(true);
    expect(room.players[0]!.score).toBe(payload.attempts[0]!.points);
    expect(room.players[0]!.score).toBeGreaterThan(400);
    void revealMathRound;
    void setReady;
  });

  it("doubles a General Knowledge score the same way", () => {
    const now = 1_000;
    const host = makePlayer("p1", "Ada", "t1", now);
    const room = createRoom("KNOW1", host, {
      difficulty: "easy",
      category: "all",
      rounds: 3,
      speakerMode: "everyone",
      speakerId: null,
      teamMode: false,
      teamCount: 2,
      game: "knowledge",
      subject: "mix",
    }, now);
    const bank = [{
      id: "k1",
      subject: "geography",
      level: "easy" as const,
      question: "What is the capital of France?",
      answer: "Paris",
      accept: [],
      fact: "Paris is the capital.",
      strict: false,
      source: "test",
    }];
    playDoubleIt(room, "p1", now);
    const question = beginKnowledgeRound(room, bank, now, timings, () => 0)!;
    submitKnowledgeAnswer(room, bank, "p1", question.answer, now, timings);
    const payload = knowledgeRevealPayload(room, bank)!;
    expect(payload.attempts[0]?.doubled).toBe(true);
    expect(payload.attempts[0]?.doublePaid).toBe(true);
    expect(room.players[0]!.score).toBe(payload.attempts[0]!.points);
    expect(room.players[0]!.score).toBeGreaterThan(400);
  });
});
