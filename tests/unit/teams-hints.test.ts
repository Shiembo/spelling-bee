import { describe, expect, it } from "vitest";
import {
  addPlayer,
  beginRound,
  createRoom,
  makePlayer,
  markDisconnected,
  revealPayload,
  setReady,
  submitAnswer,
  tickRoom,
  type WordEntry,
} from "../../src/shared/engine";
import { resultHeadline, teamHeadline } from "../../src/shared/headline";
import { hintForRejoin, hintedPoints, requestHint } from "../../src/shared/hints";
import { scoreAnswer } from "../../src/shared/scoring";
import {
  pickTeam,
  setTeamMode,
  shuffleTeams,
  teamStandings,
} from "../../src/shared/teams";

const word: WordEntry = {
  id: "colour",
  word: "colour",
  sentence: "The colour of the leaves changed in October.",
  accept: ["color"],
  category: "nature",
  difficulty: "medium",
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
    difficulty: "medium",
    category: "nature",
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

function openAnswer(room: ReturnType<typeof roomWith>, at = 0) {
  beginRound(room, word, { wordMs: 80, slowMs: 80, sentenceMs: 80 }, at, timings);
  tickRoom(room, room.answerOpensAt!, timings);
  return room.answerOpensAt!;
}

describe("team mode", () => {
  it("leaves scores and standings alone when team mode is off", () => {
    const room = roomWith(["Ada", "Ben"]);
    expect(teamStandings(room)).toEqual([]);
    expect(room.players.every((player) => player.teamId == null)).toBe(true);
    const openAt = openAnswer(room);
    submitAnswer(room, "p1", "colour", openAt, timings);
    submitAnswer(room, "p2", "colour", openAt, timings);
    expect(room.players[0]?.score).toBe(room.players[1]?.score);
    expect(room.players[0]?.score).toBeGreaterThan(0);
    expect(teamStandings(room)).toEqual([]);
  });

  it("lets the host turn teams on, balance players, and shuffle", () => {
    const room = roomWith(["Ada", "Ben", "Cara", "Dev", "Eve"]);
    expect(setTeamMode(room, "p2", true, 2, 2_000)).toMatch(/host/);
    expect(setTeamMode(room, "p1", true, 2, 2_000)).toBeNull();
    const counts = teamStandings(room).map((team) => team.memberCount).sort();
    expect(counts).toEqual([2, 3]);
    expect(shuffleTeams(room, "p2", 2_100)).toMatch(/host/);
    expect(shuffleTeams(room, "p1", 2_100, () => 0)).toBeNull();
    expect(teamStandings(room).every((team) => team.memberCount === 2 || team.memberCount === 3)).toBe(true);
    expect(room.players.every((player) => player.teamId === "foxes" || player.teamId === "herons")).toBe(true);
  });

  it("scores uneven teams by the average of member scores", () => {
    const room = roomWith(["Ada", "Ben", "Cara"]);
    setTeamMode(room, "p1", true, 2, 2_000);
    pickTeam(room, "p1", "foxes", 2_100);
    pickTeam(room, "p2", "foxes", 2_100);
    pickTeam(room, "p3", "herons", 2_100);
    room.players[0]!.score = 100;
    room.players[1]!.score = 50;
    room.players[2]!.score = 90;
    const standings = teamStandings(room);
    expect(standings.find((team) => team.id === "foxes")?.score).toBe(75);
    expect(standings.find((team) => team.id === "herons")?.score).toBe(90);
    expect(standings[0]?.id).toBe("herons");
  });

  it("puts a late joiner on the smallest team", () => {
    const room = roomWith(["Ada", "Ben", "Cara"]);
    setTeamMode(room, "p1", true, 2, 2_000);
    pickTeam(room, "p1", "foxes", 2_100);
    pickTeam(room, "p2", "foxes", 2_100);
    pickTeam(room, "p3", "herons", 2_100);
    const late = makePlayer("p4", "Dev", "t4", 2_200);
    expect(addPlayer(room, late, 2_200)).toBeNull();
    expect(late.teamId).toBe("herons");
  });

  it("keeps a dropped player in the team average and drops a leaver from it", () => {
    const room = roomWith(["Ada", "Ben", "Cara"]);
    setTeamMode(room, "p1", true, 2, 2_000);
    pickTeam(room, "p1", "foxes", 2_100);
    pickTeam(room, "p2", "foxes", 2_100);
    pickTeam(room, "p3", "herons", 2_100);
    room.players[0]!.score = 80;
    room.players[1]!.score = 40;
    markDisconnected(room, "p2", 2_200, timings);
    expect(teamStandings(room).find((team) => team.id === "foxes")?.score).toBe(60);
    expect(teamStandings(room).find((team) => team.id === "foxes")?.memberCount).toBe(2);
    room.players = room.players.filter((player) => player.id !== "p2");
    expect(teamStandings(room).find((team) => team.id === "foxes")?.score).toBe(80);
    expect(teamStandings(room).find((team) => team.id === "foxes")?.memberCount).toBe(1);
  });

  it("balances twenty players across four teams", () => {
    const names = Array.from({ length: 20 }, (_, index) => `P${index + 1}`);
    const room = roomWith(names);
    expect(setTeamMode(room, "p1", true, 4, 2_000)).toBeNull();
    const counts = teamStandings(room).map((team) => team.memberCount);
    expect(counts).toHaveLength(4);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(20);
    room.players.forEach((player, index) => {
      player.score = index * 10;
    });
    const standings = teamStandings(room);
    for (const team of standings) {
      const members = room.players.filter((player) => player.teamId === team.id);
      const average = Math.round(members.reduce((sum, player) => sum + player.score, 0) / members.length);
      expect(team.score).toBe(average);
    }
  });

  it("shares a rank when two teams tie", () => {
    const room = roomWith(["Ada", "Ben"]);
    setTeamMode(room, "p1", true, 2, 2_000);
    room.players[0]!.score = 40;
    room.players[1]!.score = 40;
    const standings = teamStandings(room);
    expect(standings[0]?.score).toBe(40);
    expect(standings[1]?.score).toBe(40);
    expect(standings[0]?.rank).toBe(1);
    expect(standings[1]?.rank).toBe(1);
  });
});

describe("hints", () => {
  it("gives one private hint and halves a correct answer", () => {
    const room = roomWith(["Ada", "Ben"]);
    const openAt = openAnswer(room);
    const first = requestHint(room, "p1", openAt);
    expect(first).toEqual({ hint: { firstLetter: "C", length: 6, round: 1 } });
    expect(JSON.stringify(first)).not.toContain("colour");
    expect(JSON.stringify(first)).not.toContain("color");
    expect(requestHint(room, "p1", openAt + 1)).toEqual(first);
    submitAnswer(room, "p1", "colour", openAt, timings);
    submitAnswer(room, "p2", "colour", openAt, timings);
    const plain = room.players[1]!.score;
    expect(room.players[0]!.score).toBe(hintedPoints(plain, true));
    expect(revealPayload(room)?.attempts.find((attempt) => attempt.playerId === "p1")?.points).toBe(room.players[0]!.score);
  });

  it("refuses a second hint on a later word and does not leak the word on rejoin", () => {
    const room = roomWith(["Ada"]);
    const openAt = openAnswer(room);
    expect(requestHint(room, "p1", openAt)).toMatchObject({ hint: { firstLetter: "C", length: 6 } });
    submitAnswer(room, "p1", "colour", openAt, timings);
    const rejoin = hintForRejoin(room, "p1");
    expect(rejoin).toBeNull();
    room.phase = "leaderboard";
    beginRound(room, word, { wordMs: 80, slowMs: 80, sentenceMs: 80 }, 5_000, timings);
    tickRoom(room, room.answerOpensAt!, timings);
    expect(requestHint(room, "p1", room.answerOpensAt!)).toEqual({ error: "You have already used your hint." });
    expect(hintForRejoin(room, "p1")).toBeNull();
  });

  it("halves the doubled final-word score after a hint", () => {
    const room = roomWith(["Ada", "Ben"], 1);
    const openAt = openAnswer(room);
    expect(requestHint(room, "p1", openAt)).toMatchObject({ hint: { length: 6 } });
    submitAnswer(room, "p1", "colour", openAt, timings);
    submitAnswer(room, "p2", "colour", openAt, timings);
    const full = scoreAnswer({
      correct: true,
      elapsedMs: 0,
      answerMs: 25_000,
      streakAfter: 1,
      finalRound: true,
    }).total;
    expect(full).toBe(2000);
    expect(room.players[1]!.score).toBe(full);
    expect(room.players[0]!.score).toBe(1000);
    expect(revealPayload(room)?.attempts.find((attempt) => attempt.playerId === "p1")?.points).toBe(1000);
  });

  it("does not offer a hint after the spelling is in", () => {
    const room = roomWith(["Ada", "Ben"]);
    const openAt = openAnswer(room);
    submitAnswer(room, "p1", "colour", openAt, timings);
    expect(requestHint(room, "p1", openAt + 5)).toEqual({ error: "That spelling is already in." });
  });
});

describe("result headlines", () => {
  it("uses a light line when nobody scored", () => {
    expect(resultHeadline([
      { nickname: "Ada", score: 0 },
      { nickname: "Ben", score: 0 },
      { nickname: "Cara", score: 0 },
      { nickname: "Dev", score: 0 },
    ])).toBe("Nobody cracked it this time.");
    expect(teamHeadline([
      { name: "Foxes", score: 0 },
      { name: "Herons", score: 0 },
    ])).toBe("Nobody cracked it this time.");
  });

  it("names joint winners when two or three players tie", () => {
    expect(resultHeadline([
      { nickname: "Ada", score: 80 },
      { nickname: "Ben", score: 80 },
    ])).toBe("Ada and Ben win.");
    expect(resultHeadline([
      { nickname: "Ada", score: 80 },
      { nickname: "Ben", score: 80 },
      { nickname: "Cara", score: 80 },
      { nickname: "Dev", score: 10 },
    ])).toBe("Ada, Ben and Cara win.");
    expect(resultHeadline([
      { nickname: "Ada", score: 90 },
      { nickname: "Ben", score: 10 },
    ])).toBe("Ada wins.");
  });

  it("names tied teams and falls back when more than three players tie", () => {
    expect(teamHeadline([
      { name: "Foxes", score: 70 },
      { name: "Herons", score: 70 },
    ])).toBe("Foxes and Herons win.");
    expect(resultHeadline([
      { nickname: "Ada", score: 10 },
      { nickname: "Ben", score: 10 },
      { nickname: "Cara", score: 10 },
      { nickname: "Dev", score: 10 },
    ])).toBe("4 players tied.");
  });
});

describe("ready still starts a team game", () => {
  it("assigns any missing team before the countdown", () => {
    const room = roomWith(["Ada", "Ben"]);
    room.settings.teamMode = true;
    room.settings.teamCount = 2;
    setReady(room, "p1", true, 1_000, timings);
    setReady(room, "p2", true, 1_000, timings);
    expect(room.phase).toBe("countdown");
    expect(room.players.every((player) => player.teamId)).toBe(true);
  });
});
