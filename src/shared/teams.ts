import type { GameRoom } from "./engine.js";
import type { TeamStanding } from "./protocol.js";

export const TEAM_PRESETS = [
  { id: "foxes", name: "Foxes", colour: "#b8431f" },
  { id: "herons", name: "Herons", colour: "#1f5a40" },
  { id: "badgers", name: "Badgers", colour: "#8a5a12" },
  { id: "otters", name: "Otters", colour: "#245b8a" },
] as const;

export function teamModeOn(room: GameRoom): boolean {
  return Boolean(room.settings.teamMode);
}

export function teamCountOf(room: GameRoom): 2 | 3 | 4 {
  const count = room.settings.teamCount;
  if (count === 3 || count === 4) return count;
  return 2;
}

export function activeTeams(room: GameRoom) {
  return TEAM_PRESETS.slice(0, teamCountOf(room));
}

function membersOf(room: GameRoom, teamId: string) {
  return room.players.filter((player) => player.teamId === teamId);
}

export function smallestTeamId(room: GameRoom): string {
  const teams = activeTeams(room);
  let best = teams[0]!;
  let bestCount = membersOf(room, best.id).length;
  for (const team of teams.slice(1)) {
    const count = membersOf(room, team.id).length;
    if (count < bestCount) {
      best = team;
      bestCount = count;
    }
  }
  return best.id;
}

export function assignSmallestTeam(room: GameRoom, playerId: string): void {
  if (!teamModeOn(room)) return;
  const player = room.players.find((entry) => entry.id === playerId);
  if (!player || player.teamId) return;
  player.teamId = smallestTeamId(room);
}

export function balanceTeams(room: GameRoom): void {
  if (!teamModeOn(room)) {
    for (const player of room.players) player.teamId = null;
    return;
  }
  const allowed = new Set<string>(activeTeams(room).map((team) => team.id));
  for (const player of room.players) {
    if (!player.teamId || !allowed.has(player.teamId)) player.teamId = null;
  }
  for (const player of room.players) assignSmallestTeam(room, player.id);
}

export function setTeamMode(room: GameRoom, actorId: string, enabled: boolean, count: number, now: number): string | null {
  if (room.hostId !== actorId) return "Only the host can change team mode.";
  if (room.phase !== "lobby" && room.phase !== "podium") return "Teams can change between games.";
  if (count !== 2 && count !== 3 && count !== 4) return "Choose 2, 3 or 4 teams.";
  room.settings.teamMode = enabled;
  room.settings.teamCount = count;
  balanceTeams(room);
  room.updatedAt = now;
  return null;
}

export function pickTeam(room: GameRoom, playerId: string, teamId: string, now: number): string | null {
  if (!teamModeOn(room)) return "Team mode is off.";
  if (room.phase !== "lobby" && room.phase !== "podium") return "Teams can be picked between games.";
  if (!activeTeams(room).some((team) => team.id === teamId)) return "That team is not in this game.";
  const player = room.players.find((entry) => entry.id === playerId);
  if (!player) return "You are not in this room.";
  player.teamId = teamId;
  room.updatedAt = now;
  return null;
}

export function shuffleTeams(room: GameRoom, actorId: string, now: number, random: () => number = Math.random): string | null {
  if (room.hostId !== actorId) return "Only the host can shuffle the teams.";
  if (!teamModeOn(room)) return "Team mode is off.";
  if (room.phase !== "lobby" && room.phase !== "podium") return "Teams can change between games.";
  const order = [...room.players];
  for (let index = order.length - 1; index > 0; index--) {
    const swap = Math.floor(random() * (index + 1));
    const current = order[index]!;
    order[index] = order[swap]!;
    order[swap] = current;
  }
  const teams = activeTeams(room);
  order.forEach((player, index) => {
    player.teamId = teams[index % teams.length]!.id;
  });
  room.updatedAt = now;
  return null;
}

export function teamStandings(room: GameRoom): TeamStanding[] {
  if (!teamModeOn(room)) return [];
  const rows = activeTeams(room).map((team) => {
    const members = membersOf(room, team.id);
    const total = members.reduce((sum, player) => sum + player.score, 0);
    return {
      id: team.id,
      name: team.name,
      colour: team.colour,
      score: members.length ? Math.round(total / members.length) : 0,
      memberCount: members.length,
      rank: 0,
    };
  });
  rows.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  let rank = 0;
  let previous = Number.NaN;
  rows.forEach((row, index) => {
    if (row.score !== previous) rank = index + 1;
    row.rank = rank;
    previous = row.score;
  });
  return rows;
}
