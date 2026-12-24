import { describe, expect, it } from "vitest";
import { beginRound, createRoom, makePlayer, maybeAdvanceFromAnswers, submitAnswer, tickRoom, type WordEntry } from "../../src/shared/engine";
import { pauseRoom, removePlayer, restartRoom, resumeRoom, seatWasRemoved } from "../../src/shared/host-controls";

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
});
