import { describe, expect, it } from "vitest";
import { extrasFrom } from "../../src/shared/tv";
import { spellingRevealForTv, tvRoundMessage } from "../../src/server/tv";
import { beginRound, createRoom, makePlayer, revealRound, submitAnswer } from "../../src/shared/engine";

describe("TV payloads", () => {
  it("ignores unknown fields and reads later team or maths extras", () => {
    expect(extrasFrom({ type: "state", mystery: true })).toEqual({});
    expect(extrasFrom({
      teams: [{ id: "a", name: "Honey", score: 12, extra: "nope" }, { name: "" }],
      maths: { prompt: "7 + 5", answered: 2 },
    })).toEqual({
      teams: [{ id: "a", name: "Honey", score: 12, rank: undefined }],
      maths: { prompt: "7 + 5", answered: 2, answering: undefined },
    });
  });

  it("never puts the word on a TV round message", () => {
    const now = 1_000;
    const host = makePlayer("p1", "Ada", "t1", now);
    const room = createRoom("ABCDE", host, { difficulty: "easy", category: "animals", rounds: 3, speakerMode: "everyone", speakerId: null }, now);
    beginRound(room, {
      id: "w1",
      word: "rabbit",
      sentence: "The rabbit hopped.",
      accept: [],
      category: "animals",
      difficulty: "easy",
    }, { wordMs: 100, slowMs: 100, sentenceMs: 100 }, now);
    const message = tvRoundMessage(room, now, {
      word: { file: "aaaaaaaaaaaaaaaa.mp3", durationMs: 100 },
      slow: { file: "bbbbbbbbbbbbbbbb.mp3", durationMs: 100 },
      sentence: { file: "cccccccccccccccc.mp3", durationMs: 100 },
    });
    const raw = JSON.stringify(message);
    expect(raw).not.toMatch(/rabbit/i);
    expect(raw).not.toMatch(/"word"\s*:\s*"rabbit"/);
    expect(message && "clips" in message ? message.clips.word.url : "missing").toBe("");
  });

  it("names the fastest correct spelling on a TV reveal catch-up", () => {
    const now = 5_000;
    const host = makePlayer("p1", "Ada", "t1", now);
    const guest = makePlayer("p2", "Ben", "t2", now);
    const room = createRoom("ABCDE", host, { difficulty: "easy", category: "animals", rounds: 3, speakerMode: "everyone", speakerId: null }, now);
    room.players.push(guest);
    beginRound(room, {
      id: "w1",
      word: "rabbit",
      sentence: "The rabbit hopped.",
      accept: [],
      category: "animals",
      difficulty: "easy",
    }, { wordMs: 100, slowMs: 100, sentenceMs: 100 }, now);
    room.phase = "answer";
    room.answerOpensAt = now;
    expect(submitAnswer(room, "p2", "rabbit", now + 400)).toBeNull();
    expect(submitAnswer(room, "p1", "rabbit", now + 900)).toBeNull();
    revealRound(room, now + 1000);
    const reveal = spellingRevealForTv(room);
    expect(reveal?.fastest[0]?.nickname).toBe("Ben");
    expect(reveal?.attempts.find((attempt) => attempt.nickname === "Ben")?.elapsedMs).toBe(400);
  });
});
