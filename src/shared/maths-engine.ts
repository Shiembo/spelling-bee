import type { Award, LeaderboardRow, RevealAttempt } from "./protocol.js";
import type { GameRoom, Timings } from "./engine.js";

const FALLBACK_TIMINGS: Timings = {
  countdownMs: 4000,
  listenPadMs: 700,
  revealMs: 7000,
  leaderboardMs: 5500,
  preloadMs: 1600,
  readyGraceMs: 45_000,
  submitGraceMs: 350,
  disconnectGraceMs: 20_000,
  finaleMs: 12_000,
};
import {
  formatSeconds,
  generateMathsQuestion,
  mathsWindowMs,
  parseMathsAnswer,
  scoreMathsAnswer,
  type MathsQuestion,
} from "./maths.js";
import { comparePreference, seenCounts } from "./history.js";
import { applyDoubleItPoints, lockDoubleItForRound, playerDoubledThisRound, shownDoublePoints } from "./double-it.js";

export interface MathsRevealAttempt extends RevealAttempt {
  elapsedMs: number | null;
}

export interface MathsRevealPayload {
  prompt: string;
  answer: number;
  working: string;
  attempts: MathsRevealAttempt[];
  fastest: { nickname: string; elapsedMs: number }[];
}

function activePlayers(room: GameRoom) {
  return room.players.filter((player) => !player.waiting);
}

export function beginMathRound(
  room: GameRoom,
  now: number,
  timings: Timings = FALLBACK_TIMINGS,
  random: () => number = Math.random,
): MathsQuestion | null {
  const topic = room.settings.topic ?? "mix";
  const seen = seenCounts(room.players.map((player) => player.recentMaths));
  const built = generateMathsQuestion(
    room.settings.difficulty,
    topic,
    room.gameMathIds,
    room.lastMathShape,
    random,
    (id) => {
      const rank = comparePreference(id, id, seen, room.usedMathIds);
      void rank;
      const seenCount = seen.get(id) ?? 0;
      const age = room.usedMathIds.lastIndexOf(id);
      return seenCount * 10_000 + (age + 1);
    },
  );
  if (!built) return null;
  for (const player of room.players) {
    player.waiting = false;
    player.submitted = false;
    player.attempt = "";
    player.submittedAt = null;
    player.ready = false;
  }
  room.current = null;
  room.currentMaths = built;
  room.usedMathIds = room.usedMathIds.filter((id) => id !== built.id);
  room.usedMathIds.push(built.id);
  if (!room.gameMathIds.includes(built.id)) room.gameMathIds.push(built.id);
  room.lastMathShape = built.shape;
  room.roundIndex += 1;
  room.phase = "answer";
  room.playAt = now;
  room.answerOpensAt = now;
  room.answerClosesAt = now + mathsWindowMs(room.settings.difficulty);
  room.phaseEndsAt = room.answerClosesAt;
  room.countdownEndsAt = null;
  room.timesUpAt = null;
  room.updatedAt = now;
  room.mathHistory.push({ prompt: built.prompt, answer: built.answer, working: built.working });
  lockDoubleItForRound(room);
  void timings;
  return built;
}

export function submitMathAnswer(
  room: GameRoom,
  playerId: string,
  text: string,
  now: number,
  timings: Timings = FALLBACK_TIMINGS,
): string | null {
  if (room.phase !== "answer") return "Answers are closed.";
  if (room.answerOpensAt == null || room.answerClosesAt == null) return "Answers are closed.";
  if (now > room.answerClosesAt + timings.submitGraceMs) return "Time is up.";
  const player = room.players.find((entry) => entry.id === playerId);
  if (!player) return "You are not in this room.";
  if (player.waiting) return "You will join from the next question.";
  if (player.submitted) return null;
  const value = parseMathsAnswer(text);
  if (value == null) return "Enter a whole number.";
  player.submitted = true;
  player.attempt = String(value);
  player.submittedAt = Math.min(now, room.answerClosesAt);
  player.lastSeen = now;
  room.updatedAt = now;
  maybeFinishMaths(room, now, timings);
  return null;
}

export function maybeFinishMaths(room: GameRoom, now: number, timings: Timings = FALLBACK_TIMINGS): void {
  if (room.phase !== "answer") return;
  const contenders = activePlayers(room).filter((player) => player.connected || now - player.lastSeen < timings.disconnectGraceMs);
  if (contenders.length === 0) return;
  if (contenders.every((player) => player.submitted)) revealMathRound(room, now, timings);
}

export function revealMathRound(room: GameRoom, now: number, timings: Timings = FALLBACK_TIMINGS): void {
  if (!room.currentMaths || room.phase === "reveal" || room.phase === "leaderboard" || room.phase === "podium") return;
  const question = room.currentMaths;
  const finalRound = room.roundIndex >= room.settings.rounds;
  const answerMs = mathsWindowMs(room.settings.difficulty);
  const opens = room.answerOpensAt ?? now;

  for (const player of activePlayers(room)) {
    const given = player.submitted ? parseMathsAnswer(player.attempt) : null;
    const correct = given != null && given === question.answer;
    if (correct) {
      player.streak += 1;
      player.bestStreak = Math.max(player.bestStreak, player.streak);
      player.correctCount += 1;
      const elapsed = Math.max(0, (player.submittedAt ?? now) - opens);
      if (player.fastestMs == null || elapsed < player.fastestMs) player.fastestMs = elapsed;
      player.score += applyDoubleItPoints(
        player,
        room.roundIndex,
        scoreMathsAnswer({
          correct: true,
          elapsedMs: elapsed,
          answerMs,
          streakAfter: player.streak,
          finalRound,
        }).total,
        true,
      );
    } else {
      applyDoubleItPoints(player, room.roundIndex, 0, false);
      player.streak = 0;
    }
  }

  const winners = fastestCorrect(room);
  for (const winner of winners) winner.firsts += 1;

  room.phase = "reveal";
  room.phaseEndsAt = now + timings.revealMs;
  room.updatedAt = now;
}

function fastestCorrect(room: GameRoom) {
  const opens = room.answerOpensAt ?? 0;
  const correct = activePlayers(room).filter((player) => {
    if (!player.submitted || !room.currentMaths) return false;
    return parseMathsAnswer(player.attempt) === room.currentMaths.answer;
  });
  if (!correct.length) return [];
  const best = Math.min(...correct.map((player) => Math.max(0, (player.submittedAt ?? opens) - opens)));
  return correct.filter((player) => Math.max(0, (player.submittedAt ?? opens) - opens) === best);
}

export function mathsRevealPayload(room: GameRoom): MathsRevealPayload | null {
  if (!room.currentMaths) return null;
  const finalRound = room.roundIndex >= room.settings.rounds;
  const answerMs = mathsWindowMs(room.settings.difficulty);
  const opens = room.answerOpensAt ?? 0;
  const attempts: MathsRevealAttempt[] = activePlayers(room).map((player) => {
    const given = player.submitted ? parseMathsAnswer(player.attempt) : null;
    const correct = given != null && given === room.currentMaths!.answer;
    const elapsedMs = player.submitted ? Math.max(0, (player.submittedAt ?? opens) - opens) : null;
    const raw = correct
      ? scoreMathsAnswer({
          correct: true,
          elapsedMs: elapsedMs ?? 0,
          answerMs,
          streakAfter: player.streak,
          finalRound,
        }).total
      : 0;
    const doubled = playerDoubledThisRound(player, room.roundIndex);
    const points = shownDoublePoints(player, room.roundIndex, raw, correct);
    return {
      playerId: player.id,
      nickname: player.nickname,
      attempt: player.attempt,
      correct,
      points,
      streak: player.streak,
      elapsedMs,
      doubled,
      doublePaid: Boolean(doubled && correct),
    };
  });
  const fastest = attempts
    .filter((attempt) => attempt.correct && attempt.elapsedMs != null)
    .sort((a, b) => (a.elapsedMs ?? 0) - (b.elapsedMs ?? 0) || a.nickname.localeCompare(b.nickname))
    .slice(0, 4)
    .map((attempt) => ({ nickname: attempt.nickname, elapsedMs: attempt.elapsedMs ?? 0 }));
  return {
    prompt: room.currentMaths.prompt,
    answer: room.currentMaths.answer,
    working: room.currentMaths.working,
    attempts,
    fastest,
  };
}

export function firstLine(fastest: { nickname: string; elapsedMs: number }[]): string {
  if (!fastest.length) return "Nobody got it right.";
  const best = fastest[0]!.elapsedMs;
  const leaders = fastest.filter((entry) => entry.elapsedMs === best);
  const names = leaders.map((entry) => entry.nickname);
  const label = names.length === 1 ? names[0]! : names.join(" and ");
  return `First: ${label}, ${formatSeconds(best)} seconds`;
}

export function buildMathAwards(room: GameRoom): Award[] {
  const awards: Award[] = [];
  const ranked = [...room.players].sort((a, b) => b.firsts - a.firsts || (a.fastestMs ?? 1e9) - (b.fastestMs ?? 1e9) || a.nickname.localeCompare(b.nickname));
  const fastest = ranked[0];
  if (fastest && fastest.firsts > 0) {
    awards.push({
      id: "fastest",
      title: "Fastest player",
      detail: fastest.firsts === 1 ? "First on 1 question" : `First on ${fastest.firsts} questions`,
      playerId: fastest.id,
      nickname: fastest.nickname,
    });
  }
  const quick = [...room.players]
    .filter((player) => player.fastestMs != null)
    .sort((a, b) => (a.fastestMs ?? 0) - (b.fastestMs ?? 0) || a.nickname.localeCompare(b.nickname))[0];
  if (quick && quick.fastestMs != null) {
    awards.push({
      id: "quick",
      title: "Quickest correct answer",
      detail: `${formatSeconds(quick.fastestMs)} seconds`,
      playerId: quick.id,
      nickname: quick.nickname,
    });
  }
  const streaker = [...room.players].sort((a, b) => b.bestStreak - a.bestStreak)[0];
  if (streaker && streaker.bestStreak >= 2) {
    awards.push({
      id: "streak",
      title: "Best streak",
      detail: `${streaker.bestStreak} correct in a row`,
      playerId: streaker.id,
      nickname: streaker.nickname,
    });
  }
  const perfect = room.players.find((player) => player.correctCount === room.settings.rounds && room.settings.rounds > 0);
  if (perfect) {
    awards.push({
      id: "perfect",
      title: "Clean sheet",
      detail: "Every question answered correctly",
      playerId: perfect.id,
      nickname: perfect.nickname,
    });
  }
  return awards.slice(0, 4);
}

export function mathsLeaderboardRows(room: GameRoom): LeaderboardRow[] {
  const ranked = [...room.players].sort((a, b) => b.score - a.score || a.nickname.localeCompare(b.nickname));
  return ranked.map((player, index) => {
    const rank = index + 1;
    const previousRank = room.previousRanks[player.id] ?? rank;
    return {
      playerId: player.id,
      nickname: player.nickname,
      score: player.score,
      rank,
      previousRank,
      delta: previousRank - rank,
    };
  });
}
