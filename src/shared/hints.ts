import type { GameRoom } from "./engine.js";

export interface HintView {
  firstLetter: string;
  length: number;
  round: number;
}

export function hintedPoints(total: number, hinted: boolean): number {
  if (!hinted) return total;
  return Math.round(total / 2);
}

export function usedHintThisRound(room: GameRoom, playerId: string): boolean {
  const player = room.players.find((entry) => entry.id === playerId);
  return Boolean(player && room.current && player.hintedRound === room.roundIndex);
}

export function requestHint(room: GameRoom, playerId: string, now: number): { hint: HintView } | { error: string } {
  if (room.settings.game === "maths") return { error: "Hints are only for spelling." };
  if (room.settings.game === "knowledge") return knowledgeHint(room, playerId, now);
  if (room.phase !== "listen" && room.phase !== "answer") return { error: "A hint is only for the word being played." };
  if (!room.current) return { error: "A hint is only for the word being played." };
  const player = room.players.find((entry) => entry.id === playerId);
  if (!player) return { error: "You are not in this room." };
  if (player.waiting) return { error: "You will join from the next word." };
  if (player.submitted) return { error: "That spelling is already in." };
  if (player.hintUsed && player.hintedRound !== room.roundIndex) return { error: "You have already used your hint." };
  player.hintUsed = true;
  player.hintedRound = room.roundIndex;
  room.updatedAt = now;
  const word = room.current.word;
  return {
    hint: {
      firstLetter: word.slice(0, 1).toUpperCase(),
      length: word.length,
      round: room.roundIndex,
    },
  };
}

function knowledgeHint(room: GameRoom, playerId: string, now: number): { hint: HintView } | { error: string } {
  if (room.phase !== "answer" || !room.currentKnowledge) return { error: "A hint is only for the question being played." };
  const answer = room.currentKnowledge.answer.trim();
  const wordLike = !room.currentKnowledge.strict && answer.length >= 4 && /^[\p{L}][\p{L} .'-]*$/u.test(answer) && !/^\d+$/.test(answer);
  if (!wordLike) return { error: "Hints are off for this question." };
  const player = room.players.find((entry) => entry.id === playerId);
  if (!player) return { error: "You are not in this room." };
  if (player.waiting) return { error: "You will join from the next question." };
  if (player.submitted) return { error: "That answer is already in." };
  if (player.hintUsed && player.hintedRound !== room.roundIndex) return { error: "You have already used your hint." };
  player.hintUsed = true;
  player.hintedRound = room.roundIndex;
  room.updatedAt = now;
  return { hint: { firstLetter: answer.slice(0, 1).toUpperCase(), length: answer.length, round: room.roundIndex } };
}

export function resetHints(room: GameRoom): void {
  for (const player of room.players) {
    player.hintUsed = false;
    player.hintedRound = null;
  }
}

export function hintForRejoin(room: GameRoom, playerId: string): HintView | null {
  if (!usedHintThisRound(room, playerId)) return null;
  if (room.settings.game === "knowledge" && room.phase === "answer" && room.currentKnowledge) {
    const answer = room.currentKnowledge.answer.trim();
    return { firstLetter: answer.slice(0, 1).toUpperCase(), length: answer.length, round: room.roundIndex };
  }
  if ((room.phase !== "listen" && room.phase !== "answer") || !room.current) return null;
  return {
    firstLetter: room.current.word.slice(0, 1).toUpperCase(),
    length: room.current.word.length,
    round: room.roundIndex,
  };
}
