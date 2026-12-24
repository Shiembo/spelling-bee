import { describe, expect, it } from "vitest";
import { MAX_PLAYERS } from "../../src/shared/constants";
import {
  addPlayer,
  allowReaction,
  beginRound,
  cleanNickname,
  createRoom,
  makePlayer,
  markDisconnected,
  openPodium,
  pickWord,
  revealPayload,
  setReady,
  setSpeaker,
  skipFinale,
  speakerLabel,
  TV_SPEAKER_ID,
  submitAnswer,
  tickRoom,
  leaderboardRows,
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
  finaleMs: 400,
};

function roomWith(names: string[]) {
  const now = 1_000;
  const host = makePlayer("p1", names[0]!, "t1", now);
  const room = createRoom("ABCDE", host, { difficulty: "easy", category: "animals", rounds: 3, speakerMode: "everyone", speakerId: null, teamMode: false, teamCount: 2 }, now);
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
    const settings = { difficulty: "easy" as const, category: "animals" as const, rounds: 3, speakerMode: "everyone" as const, speakerId: null, teamMode: false, teamCount: 2 as const };
    const first = pickWord(bank, settings, [], () => 0)!;
    const second = pickWord(bank, settings, [first.id], () => 0)!;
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

  it("caps a room at 32 players", () => {
    const names = Array.from({ length: MAX_PLAYERS }, (_, index) => `P${index + 1}`);
    const room = roomWith(names);
    expect(room.players).toHaveLength(32);
    const problem = addPlayer(room, makePlayer("extra", "Extra", "tx", 2), 2);
    expect(problem).toMatch(/full/);
  });

  it("falls back to the host when the chosen speaker disconnects", () => {
    const room = roomWith(["Ada", "Ben"]);
    expect(setSpeaker(room, "p1", "one", "p2", 1000)).toBeNull();
    expect(room.settings.speakerId).toBe("p2");
    markDisconnected(room, "p2", 1100, timings);
    expect(room.settings.speakerId).toBe("p1");
  });

  it("lets the host pick the TV as the one speaker", () => {
    const room = roomWith(["Ada", "Ben"]);
    expect(setSpeaker(room, "p1", "one", TV_SPEAKER_ID, 1000)).toBeNull();
    expect(room.settings.speakerId).toBe("tv");
    expect(speakerLabel(room)).toBe("the TV");
    markDisconnected(room, "p2", 1100, timings);
    expect(room.settings.speakerId).toBe("tv");
  });

  it("rate-limits reactions and lets the host skip the finale", () => {
    const room = roomWith(["Ada", "Ben"]);
    expect(allowReaction(room, "p1", 1000)).toBe(true);
    expect(allowReaction(room, "p1", 1800)).toBe(false);
    expect(allowReaction(room, "p1", 2600)).toBe(true);
    openPodium(room, 3000, timings);
    expect(room.finaleEndsAt).toBe(3400);
    expect(skipFinale(room, "p2", 3100)).toMatch(/host/);
    expect(skipFinale(room, "p1", 3100)).toBeNull();
    expect(room.finaleEndsAt).toBe(3100);
  });

  it("gives tied players the same place", () => {
    const room = roomWith(["Ada", "Ben", "Cara"]);
    room.players[0]!.score = 20;
    room.players[1]!.score = 20;
    room.players[2]!.score = 5;
    expect(leaderboardRows(room).map((row) => row.rank)).toEqual([1, 1, 3]);
  });

  it("doubles the score on the final word", () => {
    const room = roomWith(["Ada"]);
    room.settings.rounds = 1;
    beginRound(room, word, { wordMs: 80, slowMs: 80, sentenceMs: 80 }, 0, timings);
    tickRoom(room, room.answerOpensAt!, timings);
    submitAnswer(room, "p1", "rabbit", room.answerOpensAt!, timings);
    expect(room.players[0]?.score).toBeGreaterThan(1000);
  });
});
