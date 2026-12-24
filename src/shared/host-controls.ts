import { ensureSpeaker, resetForReplay, transferHost, type GameRoom } from "./engine.js";

function hostOnly(room: GameRoom, actorId: string): string | null {
  if (room.hostId !== actorId) return "Only the host can do that.";
  return null;
}

function shift(value: number | null, delta: number): number | null {
  return value == null ? null : value + delta;
}

export function pauseRoom(room: GameRoom, actorId: string, now: number): string | null {
  const denied = hostOnly(room, actorId);
  if (denied) return denied;
  if (room.phase === "lobby") return "Pause works once the game has started.";
  if (room.pausedAt != null) return null;
  const host = room.players.find((player) => player.id === actorId);
  room.pausedAt = now;
  room.pausedBy = host?.nickname ?? "the host";
  room.updatedAt = now;
  return null;
}

export function resumeRoom(room: GameRoom, actorId: string, now: number): string | null {
  const denied = hostOnly(room, actorId);
  if (denied) return denied;
  if (room.pausedAt == null) return null;
  const delta = Math.max(0, now - room.pausedAt);
  room.phaseEndsAt = shift(room.phaseEndsAt, delta);
  room.answerOpensAt = shift(room.answerOpensAt, delta);
  room.answerClosesAt = shift(room.answerClosesAt, delta);
  room.playAt = shift(room.playAt, delta);
  room.countdownEndsAt = shift(room.countdownEndsAt, delta);
  room.finaleStartsAt = shift(room.finaleStartsAt, delta);
  room.finaleEndsAt = shift(room.finaleEndsAt, delta);
  room.timesUpAt = shift(room.timesUpAt, delta);
  room.readyWaitStartedAt = shift(room.readyWaitStartedAt, delta);
  for (const player of room.players) {
    player.submittedAt = shift(player.submittedAt, delta);
  }
  room.pausedAt = null;
  room.pausedBy = "";
  room.updatedAt = now;
  return null;
}

export function removePlayer(room: GameRoom, actorId: string, targetId: string, now: number): string | null {
  const denied = hostOnly(room, actorId);
  if (denied) return denied;
  if (targetId === actorId) return "The host cannot remove themselves.";
  const target = room.players.find((player) => player.id === targetId);
  if (!target) return "That player is not in the room.";
  room.removedTokens.push(target.seatToken);
  room.players = room.players.filter((player) => player.id !== targetId);
  if (room.forfeit) {
    const playerIds = room.forfeit.playerIds.filter((id) => id !== targetId);
    const names = room.players.filter((player) => playerIds.includes(player.id)).map((player) => player.nickname);
    room.forfeit = playerIds.length ? { ...room.forfeit, playerIds, names } : null;
  }
  if (room.hostId === targetId) transferHost(room);
  ensureSpeaker(room);
  room.updatedAt = now;
  return null;
}

export function restartRoom(room: GameRoom, actorId: string, now: number): string | null {
  const denied = hostOnly(room, actorId);
  if (denied) return denied;
  resetForReplay(room, now);
  return null;
}

export function seatWasRemoved(room: GameRoom, seatToken: string): boolean {
  return room.removedTokens.includes(seatToken);
}
