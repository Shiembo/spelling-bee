import { describe, expect, it } from "vitest";
import { beginRound, createRoom, makePlayer, maybeAdvanceFromAnswers, revealPayload, revealRound, submitAnswer, tickRoom, type WordEntry } from "../../src/shared/engine";
import { pauseRoom, removePlayer, restartRoom, resumeRoom, seatWasRemoved } from "../../src/shared/host-controls";
import { beginKnowledgeRound, knowledgeRevealPayload, revealKnowledgeRound, submitKnowledgeAnswer } from "../../src/shared/knowledge-engine";
import type { KnowledgeQuestion } from "../../src/shared/knowledge";
import { beginMathRound, mathsRevealPayload, revealMathRound, submitMathAnswer } from "../../src/shared/maths-engine";

const word: WordEntry = {
  id: "w1",
  word: "rabbit",
  sentence: "The rabbit hopped.",
  accept: [],
  category: "animals",
  difficulty: "easy",
};

const timings = {
  countdownMs: 1000,
  listenPadMs: 50,
  revealMs: 1000,
  leaderboardMs: 1000,
  preloadMs: 20,
  readyGraceMs: 500,
  submitGraceMs: 50,
  disconnectGraceMs: 200,
  finaleMs: 1000,
};

function roomWithGuest() {
  const host = makePlayer("host", "Ada", "tok-host", 0);
  const guest = makePlayer("guest", "Ben", "tok-ben", 0);
  const room = createRoom("ABCDE", host, {
    difficulty: "easy",
    category: "animals",
    rounds: 3,
    speakerMode: "everyone",
    speakerId: null,
  }, 0);
  room.players.push(guest);
  return room;
}

describe("host controls", () => {
  it("freezes and resumes the timer in each running phase", () => {
    const room = roomWithGuest();
    room.phase = "countdown";
    room.countdownEndsAt = 1000;
    room.phaseEndsAt = 1000;
    expect(pauseRoom(room, "host", 400)).toBeNull();
    expect(tickRoom(room, 5000, timings)).toEqual([]);
    expect(room.phase).toBe("countdown");
    expect(resumeRoom(room, "host", 1400)).toBeNull();
    expect(room.countdownEndsAt).toBe(2000);

    beginRound(room, word, { wordMs: 100, slowMs: 100, sentenceMs: 100 }, 2000, timings);
    const opens = room.answerOpensAt!;
    pauseRoom(room, "host", opens - 10);
    expect(tickRoom(room, opens + 5000, timings)).toEqual([]);
    resumeRoom(room, "host", opens + 90);
    expect(room.answerOpensAt).toBe(opens + 100);

    room.phase = "answer";
    const closes = room.answerClosesAt!;
    pauseRoom(room, "host", closes - 20);
    expect(tickRoom(room, closes + 5000, timings)).toEqual([]);
    resumeRoom(room, "host", closes + 80);
    expect(room.answerClosesAt).toBe(closes + 100);

    room.phase = "reveal";
    room.phaseEndsAt = 9000;
    pauseRoom(room, "host", 8500);
    expect(tickRoom(room, 20000, timings)).toEqual([]);
    resumeRoom(room, "host", 9500);
    expect(room.phaseEndsAt).toBe(10000);

    room.phase = "leaderboard";
    room.phaseEndsAt = 12000;
    pauseRoom(room, "host", 11500);
    expect(tickRoom(room, 30000, timings)).toEqual([]);
    resumeRoom(room, "host", 12500);
    expect(room.phaseEndsAt).toBe(13000);

    room.phase = "podium";
    room.finaleEndsAt = 15000;
    pauseRoom(room, "host", 14000);
    resumeRoom(room, "host", 16000);
    expect(room.finaleEndsAt).toBe(17000);
  });

  it("refuses pause, remove, restart and end from someone who is not the host", () => {
    const room = roomWithGuest();
    room.phase = "answer";
    expect(pauseRoom(room, "guest", 10)).toMatch(/host/);
    expect(removePlayer(room, "guest", "host", 10)).toMatch(/host/);
    expect(restartRoom(room, "guest", 10)).toMatch(/host/);
    expect(room.pausedAt).toBeNull();
    expect(room.players).toHaveLength(2);
  });

  it("lets the round finish after a waiting player is removed", () => {
    const room = roomWithGuest();
    beginRound(room, word, { wordMs: 10, slowMs: 10, sentenceMs: 10 }, 0, timings);
    room.phase = "answer";
    room.answerOpensAt = 0;
    room.answerClosesAt = 10_000;
    expect(submitAnswer(room, "host", "rabbit", 10, timings)).toBeNull();
    expect(room.phase).toBe("answer");
    expect(removePlayer(room, "host", "guest", 20)).toBeNull();
    maybeAdvanceFromAnswers(room, 20, timings);
    expect(room.phase).toBe("reveal");
    expect(room.players.map((player) => player.id)).toEqual(["host"]);
    expect(seatWasRemoved(room, "tok-ben")).toBe(true);
  });

  it("clears scores and the round when the host restarts", () => {
    const room = roomWithGuest();
    room.players[0]!.score = 40;
    room.roundIndex = 2;
    room.phase = "reveal";
    room.phaseEndsAt = 5000;
    pauseRoom(room, "host", 100);
    expect(restartRoom(room, "host", 200)).toBeNull();
    expect(room.phase).toBe("lobby");
    expect(room.roundIndex).toBe(0);
    expect(room.phaseEndsAt).toBeNull();
    expect(room.pausedAt).toBeNull();
    expect(room.players.every((player) => player.score === 0)).toBe(true);
  });

  it("keeps speed points and the first-right order after a pause", () => {
    const spelling = roomWithGuest();
    beginRound(spelling, word, { wordMs: 10, slowMs: 10, sentenceMs: 10 }, 0, timings);
    spelling.phase = "answer";
    spelling.answerOpensAt = 1000;
    spelling.answerClosesAt = 20_000;
    expect(submitAnswer(spelling, "host", "rabbit", 1200, timings)).toBeNull();
    pauseRoom(spelling, "host", 1300);
    resumeRoom(spelling, "host", 6300);
    expect(submitAnswer(spelling, "guest", "rabbit", 6400, timings)).toBeNull();
    revealRound(spelling, 6400, timings);
    const spellingReveal = revealPayload(spelling)!;
    const spellingHost = spellingReveal.attempts.find((attempt) => attempt.playerId === "host")!;
    const spellingGuest = spellingReveal.attempts.find((attempt) => attempt.playerId === "guest")!;
    const spellingOpens = spelling.answerOpensAt!;
    expect(Math.max(0, (spelling.players[0]!.submittedAt ?? spellingOpens) - spellingOpens)).toBe(200);
    expect(Math.max(0, (spelling.players[1]!.submittedAt ?? spellingOpens) - spellingOpens)).toBe(400);
    expect(spellingHost.points).toBeGreaterThan(spellingGuest.points);
    expect(spelling.players[0]!.score).toBeGreaterThan(spelling.players[1]!.score);

    const maths = roomWithGuest();
    maths.settings.game = "maths";
    maths.settings.topic = "mix";
    const question = beginMathRound(maths, 1000, timings, () => 0);
    expect(question).toBeTruthy();
    expect(submitMathAnswer(maths, "host", String(question!.answer), 1200, timings)).toBeNull();
    pauseRoom(maths, "host", 1300);
    resumeRoom(maths, "host", 6300);
    expect(submitMathAnswer(maths, "guest", String(question!.answer), 6400, timings)).toBeNull();
    revealMathRound(maths, 6400, timings);
    const mathsReveal = mathsRevealPayload(maths)!;
    expect(mathsReveal.fastest[0]?.nickname).toBe("Ada");
    expect(mathsReveal.attempts.find((attempt) => attempt.playerId === "host")!.elapsedMs).toBe(200);
    expect(mathsReveal.attempts.find((attempt) => attempt.playerId === "guest")!.elapsedMs).toBe(400);
    expect(maths.players[0]!.score).toBeGreaterThan(maths.players[1]!.score);

    const knowledge = roomWithGuest();
    knowledge.settings.game = "knowledge";
    knowledge.settings.subject = "cameroon";
    const bank: KnowledgeQuestion[] = [{
      id: "cameroon-test",
      subject: "cameroon",
      level: "easy",
      question: "What is the capital of Cameroon?",
      answer: "Yaounde",
      accept: [],
      strict: false,
      fact: "Yaounde is the capital.",
      source: "https://example.test/cameroon",
    }];
    expect(beginKnowledgeRound(knowledge, bank, 1000, timings, () => 0)).toBeTruthy();
    expect(submitKnowledgeAnswer(knowledge, bank, "host", "Yaounde", 1200, timings)).toBeNull();
    pauseRoom(knowledge, "host", 1300);
    resumeRoom(knowledge, "host", 6300);
    expect(submitKnowledgeAnswer(knowledge, bank, "guest", "Yaounde", 6400, timings)).toBeNull();
    revealKnowledgeRound(knowledge, bank, 6400, timings);
    const knowledgeReveal = knowledgeRevealPayload(knowledge, bank)!;
    expect(knowledgeReveal.fastest[0]?.nickname).toBe("Ada");
    expect(knowledgeReveal.attempts.find((attempt) => attempt.playerId === "host")!.elapsedMs).toBe(200);
    expect(knowledgeReveal.attempts.find((attempt) => attempt.playerId === "guest")!.elapsedMs).toBe(400);
    expect(knowledge.players[0]!.score).toBeGreaterThan(knowledge.players[1]!.score);
  });
});
