import type { GameRoom } from "./engine.js";
import { teamStandings } from "./teams.js";
import { pickForfeit } from "./forfeits.js";

export interface RoomForfeit {
  text: string;
  names: string[];
  playerIds: string[];
  teamName?: string;
}

export function forfeitsOn(room: GameRoom): boolean {
  return room.settings.forfeitsEnabled !== false;
}

export function lastPlace(room: GameRoom): { names: string[]; playerIds: string[]; teamName?: string } | null {
  const players = room.players.filter((player) => player.connected || player.score > 0 || player.correctCount > 0 || player.furthestMiss);
  const field = players.length ? players : room.players;
  if (field.length <= 1) return null;

  if (room.settings.teamMode) {
    const teams = teamStandings(room).filter((team) => team.memberCount > 0);
    if (teams.length <= 1) return null;
    if (teams.every((team) => team.score === teams[0]?.score)) return null;
    const lowest = Math.min(...teams.map((team) => team.score));
    const losers = teams.filter((team) => team.score === lowest);
    const members = field.filter((player) => losers.some((team) => team.id === player.teamId));
    if (!members.length) return null;
    return {
      names: members.map((player) => player.nickname),
      playerIds: members.map((player) => player.id),
      teamName: losers.map((team) => team.name).join(" and "),
    };
  }

  if (field.every((player) => player.score === field[0]?.score)) return null;
  const lowest = Math.min(...field.map((player) => player.score));
  const losers = field.filter((player) => player.score === lowest);
  return {
    names: losers.map((player) => player.nickname),
    playerIds: losers.map((player) => player.id),
  };
}

export function assignForfeit(room: GameRoom, random: () => number = Math.random): RoomForfeit | null {
  if (!forfeitsOn(room)) {
    room.forfeit = null;
    return null;
  }
  const place = lastPlace(room);
  if (!place) {
    room.forfeit = null;
    return null;
  }
  room.forfeit = {
    text: pickForfeit(random),
    names: place.names,
    playerIds: place.playerIds,
    teamName: place.teamName,
  };
  return room.forfeit;
}

export function swapForfeit(room: GameRoom, actorId: string, now: number, random: () => number = Math.random): string | null {
  if (room.phase !== "podium") return "The forfeit is only for the end of the game.";
  if (!room.forfeit) return "There is no forfeit this time.";
  const host = room.hostId === actorId;
  const involved = room.forfeit.playerIds.includes(actorId);
  if (!host && !involved) return "Only the host or the player with the dare can ask for another.";
  room.forfeit = { ...room.forfeit, text: pickForfeit(random, room.forfeit.text) };
  room.updatedAt = now;
  return null;
}

export function setForfeitsEnabled(room: GameRoom, actorId: string, enabled: boolean, now: number): string | null {
  if (room.hostId !== actorId) return "Only the host can change forfeits.";
  if (room.phase !== "lobby" && room.phase !== "podium") return "Forfeits can change between games.";
  room.settings.forfeitsEnabled = enabled;
  if (!enabled) room.forfeit = null;
  room.updatedAt = now;
  return null;
}

export function canSwapForfeit(room: GameRoom, actorId: string): boolean {
  if (!room.forfeit) return false;
  return room.hostId === actorId || room.forfeit.playerIds.includes(actorId);
}
