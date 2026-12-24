import { describe, expect, it } from "vitest";
import { addPlayer, createRoom, makePlayer, openPodium } from "../../src/shared/engine";
import { FORFEITS, forfeitCount } from "../../src/shared/forfeits";
import { assignForfeit, lastPlace, setForfeitsEnabled, swapForfeit } from "../../src/shared/forfeit-room";
import { setTeamMode } from "../../src/shared/teams";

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
    forfeitsEnabled: true,
  }, now);
  names.slice(1).forEach((name, index) => {
    addPlayer(room, makePlayer(`p${index + 2}`, name, `t${index + 2}`, now), now);
  });
  return room;
}

describe("forfeits", () => {
  it("has at least 60 family dares", () => {
    expect(forfeitCount()).toBeGreaterThanOrEqual(60);
    expect(new Set(FORFEITS).size).toBe(FORFEITS.length);
    expect(FORFEITS.some((item) => /carol|Christmas|Santa|sleigh|snow/i.test(item))).toBe(true);
  });

  it("gives last place one shared dare, and skips solo or all-tied games", () => {
    const solo = roomWith(["Ada"]);
    solo.players[0]!.score = 10;
    expect(lastPlace(solo)).toBeNull();

    const tied = roomWith(["Ada", "Ben"]);
    tied.players[0]!.score = 20;
    tied.players[1]!.score = 20;
    expect(lastPlace(tied)).toBeNull();

    const room = roomWith(["Ada", "Ben", "Cara"]);
    room.players[0]!.score = 40;
    room.players[1]!.score = 10;
    room.players[2]!.score = 10;
    const place = lastPlace(room)!;
    expect(place.names.sort()).toEqual(["Ben", "Cara"]);
    openPodium(room, 2000);
    expect(room.forfeit?.text).toBeTruthy();
    expect(room.forfeit?.names.sort()).toEqual(["Ben", "Cara"]);
  });

  it("lets the last player or host swap, and lets the host turn forfeits off", () => {
    const room = roomWith(["Ada", "Ben"]);
    room.players[0]!.score = 30;
    room.players[1]!.score = 5;
    openPodium(room, 2000);
    const first = room.forfeit!.text;
    expect(swapForfeit(room, "p1", 2100, () => 0)).toBeNull();
    expect(room.forfeit!.text).not.toBe(first);
    expect(swapForfeit(room, "p2", 2200, () => 0.9)).toBeNull();
    expect(setForfeitsEnabled(room, "p2", false, 2300)).toMatch(/host/);
    expect(setForfeitsEnabled(room, "p1", false, 2300)).toBeNull();
    expect(assignForfeit(room)).toBeNull();
  });

  it("uses the losing team when teams are on", () => {
    const room = roomWith(["Ada", "Ben"]);
    setTeamMode(room, "p1", true, 2, 1000);
    room.players[0]!.teamId = "foxes";
    room.players[1]!.teamId = "herons";
    room.players[0]!.score = 40;
    room.players[1]!.score = 5;
    const place = lastPlace(room)!;
    expect(place.teamName).toBe("Herons");
    expect(place.names).toEqual(["Ben"]);
  });
});
