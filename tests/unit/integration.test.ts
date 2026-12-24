import { describe, expect, it } from "vitest";
import { addPlayer, createRoom, makePlayer, resetForReplay } from "../../src/shared/engine";
import { requestHint, resetHints } from "../../src/shared/hints";
import { beginMathRound, revealMathRound, submitMathAnswer } from "../../src/shared/maths-engine";
import { pickTeam, setTeamMode, teamStandings } from "../../src/shared/teams";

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

function mathsRoom() {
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
    topic: "bodmas",
  }, now);
  addPlayer(room, makePlayer("p2", "Ben", "t2", now), now);
  addPlayer(room, makePlayer("p3", "Cara", "t3", now), now);
  return room;
}

describe("teams and hints across both games", () => {
  it("scores a maths team by the average of its members", () => {
    const room = mathsRoom();
    expect(setTeamMode(room, "p1", true, 2, 2_000)).toBeNull();
    pickTeam(room, "p1", "foxes", 2_100);
    pickTeam(room, "p2", "foxes", 2_100);
    pickTeam(room, "p3", "herons", 2_100);
    const question = beginMathRound(room, 3_000, timings, () => 0.2)!;
    expect(submitMathAnswer(room, "p1", String(question.answer), 3_200, timings)).toBeNull();
    expect(submitMathAnswer(room, "p2", String(question.answer + 1), 3_400, timings)).toBeNull();
    expect(submitMathAnswer(room, "p3", String(question.answer), 3_300, timings)).toBeNull();
    expect(room.phase).toBe("reveal");
    const foxes = teamStandings(room).find((team) => team.id === "foxes");
    const herons = teamStandings(room).find((team) => team.id === "herons");
    expect(foxes?.memberCount).toBe(2);
    expect(foxes?.score).toBe(Math.round(((room.players[0]?.score ?? 0) + (room.players[1]?.score ?? 0)) / 2));
    expect(herons?.score).toBe(room.players[2]?.score);
    expect(herons?.score).toBeGreaterThan(foxes?.score ?? 0);
    revealMathRound(room, 3_500, timings);
  });

  it("refuses a spelling hint during Quick Maths", () => {
    const room = mathsRoom();
    beginMathRound(room, 3_000, timings, () => 0.3);
    expect(requestHint(room, "p1", 3_100)).toEqual({ error: "Hints are only for spelling." });
    expect(room.players[0]?.hintUsed).toBe(false);
  });

  it("keeps teams and clears hints when the next game starts", () => {
    const room = mathsRoom();
    setTeamMode(room, "p1", true, 2, 2_000);
    pickTeam(room, "p1", "foxes", 2_100);
    pickTeam(room, "p2", "herons", 2_100);
    room.players[0]!.hintUsed = true;
    room.players[0]!.hintedRound = 1;
    room.settings.game = "spelling";
    resetHints(room);
    expect(room.players[0]?.teamId).toBe("foxes");
    expect(room.players[1]?.teamId).toBe("herons");
    expect(room.settings.teamMode).toBe(true);
    expect(room.players.every((player) => !player.hintUsed && player.hintedRound == null)).toBe(true);
    room.players[0]!.hintUsed = true;
    resetForReplay(room, 4_000);
    expect(room.players[0]?.teamId).toBe("foxes");
    expect(room.players[0]?.hintUsed).toBe(false);
    expect(teamStandings(room)).toHaveLength(2);
  });
});
