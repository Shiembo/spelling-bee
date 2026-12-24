import type { EnginePlayer, GameRoom } from "./engine.js";

export const DOUBLE_IT_LAST_QUESTION =
  "Double It cannot be used on the last question. That question is already worth double points.";

export const DOUBLE_IT_LAST_CHANCE =
  "Last chance to play Double It. It cannot be used on the last question.";

export const DOUBLE_IT_TOO_LATE =
  "Too late. Double It has to be played before the question is shown or heard.";

export function resetDoubleIt(room: GameRoom): void {
  for (const player of room.players) {
    player.doubleItUsed = false;
    player.doubleItArmed = false;
    player.doubleItRound = null;
    player.doubleItPaid = false;
  }
}

export function upcomingDoubleRound(room: GameRoom): number {
  if (room.phase === "lobby" || room.phase === "countdown") return 1;
  if (room.phase === "leaderboard") return room.roundIndex + 1;
  return Math.max(1, room.roundIndex);
}

export function lastQuestionBlocksDoubleIt(room: GameRoom): boolean {
  return upcomingDoubleRound(room) >= room.settings.rounds;
}

export function lastChanceForDoubleIt(room: GameRoom): boolean {
  return room.phase === "leaderboard" && room.roundIndex === room.settings.rounds - 2;
}

export function canPlayDoubleIt(room: GameRoom, player: EnginePlayer): boolean {
  if (player.doubleItUsed || player.doubleItArmed) return false;
  if (player.waiting && room.phase !== "leaderboard") return false;
  if (room.phase !== "lobby" && room.phase !== "countdown" && room.phase !== "leaderboard") return false;
  if (lastQuestionBlocksDoubleIt(room)) return false;
  return true;
}

export function playDoubleIt(room: GameRoom, playerId: string, now: number): string | null {
  const player = room.players.find((entry) => entry.id === playerId);
  if (!player) return "You are not in this room.";
  if (player.doubleItArmed && !player.doubleItUsed) return null;
  if (player.doubleItUsed) return "Your Double It card is already spent.";
  if (player.waiting && room.phase !== "leaderboard") return "You will join from the next question.";
  if (room.phase === "listen" || room.phase === "answer" || room.phase === "reveal") return DOUBLE_IT_TOO_LATE;
  if (room.phase !== "lobby" && room.phase !== "countdown" && room.phase !== "leaderboard") {
    return "Double It can be played between questions, or during the get-ready countdown.";
  }
  if (lastQuestionBlocksDoubleIt(room)) return DOUBLE_IT_LAST_QUESTION;
  player.doubleItArmed = true;
  player.doubleItRound = upcomingDoubleRound(room);
  room.updatedAt = now;
  return null;
}

export function lockDoubleItForRound(room: GameRoom): void {
  for (const player of room.players) {
    if (player.doubleItArmed && !player.doubleItUsed && player.doubleItRound == null) {
      player.doubleItRound = room.roundIndex;
    }
    if (player.doubleItArmed && player.doubleItRound !== room.roundIndex) {
      player.doubleItArmed = false;
      player.doubleItRound = null;
    }
  }
}

export function playerDoubledThisRound(player: EnginePlayer, roundIndex: number): boolean {
  return player.doubleItRound === roundIndex;
}

export function applyDoubleItPoints(
  player: EnginePlayer,
  roundIndex: number,
  points: number,
  correct: boolean,
): number {
  if (!playerDoubledThisRound(player, roundIndex)) return points;
  player.doubleItUsed = true;
  player.doubleItArmed = false;
  player.doubleItPaid = Boolean(correct && points > 0);
  return correct ? points * 2 : 0;
}

export function shownDoublePoints(
  player: EnginePlayer,
  roundIndex: number,
  points: number,
  correct: boolean,
): number {
  if (!playerDoubledThisRound(player, roundIndex) || !correct) return points;
  return points * 2;
}

export function doubleItRevealNote(attempts: { nickname: string; doubled?: boolean; doublePaid?: boolean }[]): string {
  const played = attempts.filter((attempt) => attempt.doubled);
  if (!played.length) return "";
  return played.map((attempt) => {
    if (attempt.doublePaid) return `${attempt.nickname} played Double It and it paid off.`;
    return `${attempt.nickname} played Double It. The card is spent.`;
  }).join(" ");
}
