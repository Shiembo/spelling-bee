import { describe, expect, it } from "vitest";
import {
  addPlayer,
  beginRound,
  cleanNickname,
  createRoom,
  makePlayer,
  markDisconnected,
  pickWord,
  revealPayload,
  setReady,
  submitAnswer,
  tickRoom,
  type WordEntry,
} from "../../src/shared/engine";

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
};

function roomWith(names: string[]) {
  const now = 1_000;
  const host = makePlayer("p1", names[0]!, "t1", now);
  const room = createRoom("ABCDE", host, { difficulty: "easy", category: "animals", rounds: 3 }, now);
  names.slice(1).forEach((name, index) => {
    addPlayer(room, makePlayer(`p${index + 2}`, name, `t${index + 2}`, now), now);
  });
  return room;
}

describe("game state machine", () => {
  it("rejects bad nicknames and duplicate names", () => {
    expect(cleanNickname("")).toBeNull();
    expect(cleanNickname("Sam!")).toBeNull();
    const room = roomWith(["Ada"]);
    const problem = addPlayer(room, makePlayer("p2", "ada", "t2", 1), 1);
    expect(problem).toMatch(/taken/);
  });

  it("starts a countdown when every connected player is ready", () => {
    const room = roomWith(["Ada", "Ben"]);
    setReady(room, "p1", true, 1000, timings);
    expect(room.phase).toBe("lobby");
    setReady(room, "p2", true, 1000, timings);
    expect(room.phase).toBe("countdown");
  });

  it("does not let a disconnected player block the start", () => {
    const room = roomWith(["Ada", "Ben"]);
    setReady(room, "p1", true, 1000, timings);
    markDisconnected(room, "p2", 1100, timings);
    expect(room.phase).toBe("countdown");
  });

  it("hands the host role on when the creator leaves", () => {
    const room = roomWith(["Ada", "Ben"]);
    markDisconnected(room, "p1", 1200, timings);
    expect(room.hostId).toBe("p2");
  });

  it("scores on the server and hides nothing after reveal", () => {
    const room = roomWith(["Ada"]);
    beginRound(room, word, { wordMs: 100, slowMs: 140, sentenceMs: 200 }, 2000, timings);
    const openAt = room.answerOpensAt!;
    tickRoom(room, openAt, timings);
    expect(room.phase).toBe("answer");
    expect(submitAnswer(room, "p1", "  RABBIT ", openAt + 500, timings)).toBeNull();
    expect(room.phase).toBe("reveal");
    const payload = revealPayload(room)!;
    expect(payload.word).toBe("rabbit");
    expect(payload.attempts[0]?.correct).toBe(true);
    expect(room.players[0]?.score).toBeGreaterThan(500);
  });

  it("rejects a second submit and a late submit", () => {
    const room = roomWith(["Ada", "Ben"]);
    beginRound(room, word, { wordMs: 80, slowMs: 80, sentenceMs: 80 }, 0, timings);
    const openAt = room.answerOpensAt!;
    tickRoom(room, openAt, timings);
    submitAnswer(room, "p1", "rabbit", openAt + 10, timings);
    expect(submitAnswer(room, "p1", "rabbit", openAt + 20, timings)).toBeNull();
    expect(room.players[0]?.attempt).toBe("rabbit");
    const late = submitAnswer(room, "p2", "rabbit", room.answerClosesAt! + 500, timings);
    expect(late).toMatch(/closed|Time/);
  });

  it("avoids repeating a word while unused words remain", () => {
    const bank: WordEntry[] = [
      word,
      { ...word, id: "w2", word: "otter" },
    ];
    const first = pickWord(bank, { difficulty: "easy", category: "animals", rounds: 3 }, [], () => 0)!;
    const second = pickWord(bank, { difficulty: "easy", category: "animals", rounds: 3 }, [first.id], () => 0)!;
    expect(second.id).not.toBe(first.id);
  });

  it("scores the American spelling as correct", () => {
    const colour: WordEntry = {
      id: "colour",
      word: "colour",
      sentence: "The colour of the leaves changed in October.",
      accept: ["color"],
      category: "nature",
      difficulty: "medium",
    };
    const british = roomWith(["Ada"]);
    const american = roomWith(["Ben"]);
    for (const room of [british, american]) {
      beginRound(room, colour, { wordMs: 80, slowMs: 80, sentenceMs: 80 }, 0, timings);
      tickRoom(room, room.answerOpensAt!, timings);
    }
    submitAnswer(british, "p1", "colour", british.answerOpensAt! + 400, timings);
    submitAnswer(american, "p1", "color", american.answerOpensAt! + 400, timings);
    expect(revealPayload(american)?.attempts[0]?.correct).toBe(true);
    expect(revealPayload(american)?.accepted).toEqual(["color"]);
    expect(american.players[0]?.score).toBe(british.players[0]?.score);
    expect(american.players[0]?.score).toBeGreaterThan(0);
  });

  it("lets a mid-game joiner wait until the next round", () => {
    const room = roomWith(["Ada"]);
    beginRound(room, word, { wordMs: 80, slowMs: 80, sentenceMs: 80 }, 0, timings);
    room.phase = "answer";
    const late = makePlayer("p2", "Ben", "t2", 10);
    expect(addPlayer(room, late, 10)).toBeNull();
    expect(late.waiting).toBe(true);
    expect(submitAnswer(room, "p2", "rabbit", 20, timings)).toMatch(/next word/);
  });
});
