import type { Award, RevealAttempt } from "./protocol.js";
import type { GameRoom, Timings } from "./engine.js";
import { choosePreference } from "./knowledge-pick.js";
import { knowledgeMatches } from "./knowledge-match.js";
import { hintFits, knowledgeWindowMs, type KnowledgeQuestion } from "./knowledge.js";
import { scoreMathsAnswer, formatSeconds } from "./maths.js";
import { hintedPoints } from "./hints.js";

const FALLBACK: Timings = {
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

export function isKnowledgeRoom(room: GameRoom): boolean {
  return room.settings.game === "knowledge";
}

export function chooseKnowledge(
  bank: KnowledgeQuestion[],
  room: GameRoom,
  random: () => number = Math.random,
): KnowledgeQuestion | null {
  const pick = room.settings.subject ?? "mix";
  const pool = bank.filter((question) => {
    if (question.level !== room.settings.difficulty) return false;
    if (pick !== "mix" && question.subject !== pick) return false;
    if (room.gameKnowledgeIds.includes(question.id)) return false;
    return true;
  });
  if (!pool.length) return null;
  return choosePreference(pool.map((question) => question.id), room.usedKnowledgeIds, room.players.map((player) => player.recentKnowledge), random, pool);
}

export function beginKnowledgeRound(
  room: GameRoom,
  bank: KnowledgeQuestion[],
  now: number,
  timings: Timings = FALLBACK,
  random: () => number = Math.random,
): KnowledgeQuestion | null {
  const question = chooseKnowledge(bank, room, random);
  if (!question) return null;
  for (const player of room.players) {
    player.waiting = false;
    player.submitted = false;
    player.attempt = "";
    player.submittedAt = null;
    player.ready = false;
  }
  room.current = null;
  room.currentMaths = null;
  room.currentKnowledge = question;
  room.usedKnowledgeIds = room.usedKnowledgeIds.filter((id) => id !== question.id);
  room.usedKnowledgeIds.push(question.id);
  if (!room.gameKnowledgeIds.includes(question.id)) room.gameKnowledgeIds.push(question.id);
  room.roundIndex += 1;
  room.phase = "answer";
  room.playAt = now;
  room.answerOpensAt = now;
  room.answerClosesAt = now + knowledgeWindowMs(room.settings.difficulty);
  room.phaseEndsAt = room.answerClosesAt;
  room.countdownEndsAt = null;
  room.timesUpAt = null;
  room.updatedAt = now;
  room.knowledgeHistory.push({ question: question.question, answer: question.answer, fact: question.fact });
  void timings;
  return question;
}

export function submitKnowledgeAnswer(
  room: GameRoom,
  bank: KnowledgeQuestion[],
  playerId: string,
  text: string,
  now: number,
  timings: Timings = FALLBACK,
): string | null {
  if (room.phase !== "answer") return "Answers are closed.";
  if (room.answerClosesAt == null) return "Answers are closed.";
  if (now > room.answerClosesAt + timings.submitGraceMs) return "Time is up.";
  const player = room.players.find((entry) => entry.id === playerId);
  if (!player) return "You are not in this room.";
  if (player.waiting) return "You will join from the next question.";
  if (player.submitted) return null;
  const cleaned = text.trim().slice(0, 60);
  if (!cleaned) return "Type an answer first.";
  player.submitted = true;
  player.attempt = cleaned;
  player.submittedAt = Math.min(now, room.answerClosesAt);
  player.lastSeen = now;
  room.updatedAt = now;
  maybeFinishKnowledge(room, bank, now, timings);
  return null;
}

export function maybeFinishKnowledge(room: GameRoom, bank: KnowledgeQuestion[], now: number, timings: Timings = FALLBACK): void {
  if (room.phase !== "answer") return;
  const contenders = room.players.filter((player) => !player.waiting && (player.connected || now - player.lastSeen < timings.disconnectGraceMs));
  if (!contenders.length) return;
  if (contenders.every((player) => player.submitted)) revealKnowledgeRound(room, bank, now, timings);
}

export function revealKnowledgeRound(room: GameRoom, bank: KnowledgeQuestion[], now: number, timings: Timings = FALLBACK): void {
  if (!room.currentKnowledge || room.phase === "reveal" || room.phase === "leaderboard" || room.phase === "podium") return;
  const question = room.currentKnowledge;
  const finalRound = room.roundIndex >= room.settings.rounds;
  const answerMs = knowledgeWindowMs(room.settings.difficulty);
  const opens = room.answerOpensAt ?? now;
  for (const player of room.players.filter((entry) => !entry.waiting)) {
    const correct = player.submitted && knowledgeMatches(player.attempt, question, bank);
    if (correct) {
      player.streak += 1;
      player.bestStreak = Math.max(player.bestStreak, player.streak);
      player.correctCount += 1;
      const elapsed = Math.max(0, (player.submittedAt ?? now) - opens);
      if (player.fastestMs == null || elapsed < player.fastestMs) player.fastestMs = elapsed;
      const scored = scoreMathsAnswer({ correct: true, elapsedMs: elapsed, answerMs, streakAfter: player.streak, finalRound });
      const hinted = player.hintUsed && player.hintedRound === room.roundIndex;
      player.score += hintedPoints(scored.total, hinted);
    } else {
      player.streak = 0;
    }
  }
  const winners = fastestKnowledge(room, bank);
  for (const winner of winners) winner.firsts += 1;
  room.phase = "reveal";
  room.phaseEndsAt = now + timings.revealMs;
  room.updatedAt = now;
}

function fastestKnowledge(room: GameRoom, bank: KnowledgeQuestion[]) {
  const question = room.currentKnowledge;
  if (!question) return [];
  const opens = room.answerOpensAt ?? 0;
  const correct = room.players.filter((player) => !player.waiting && player.submitted && knowledgeMatches(player.attempt, question, bank));
  if (!correct.length) return [];
  const best = Math.min(...correct.map((player) => Math.max(0, (player.submittedAt ?? opens) - opens)));
  return correct.filter((player) => Math.max(0, (player.submittedAt ?? opens) - opens) === best);
}

export function knowledgeRevealPayload(room: GameRoom, bank: KnowledgeQuestion[]) {
  if (!room.currentKnowledge) return null;
  const question = room.currentKnowledge;
  const finalRound = room.roundIndex >= room.settings.rounds;
  const answerMs = knowledgeWindowMs(room.settings.difficulty);
  const opens = room.answerOpensAt ?? 0;
  const attempts: RevealAttempt[] = room.players.filter((player) => !player.waiting).map((player) => {
    const correct = player.submitted && knowledgeMatches(player.attempt, question, bank);
    const elapsedMs = player.submitted ? Math.max(0, (player.submittedAt ?? opens) - opens) : null;
    const hinted = player.hintUsed && player.hintedRound === room.roundIndex;
    const points = correct
      ? hintedPoints(scoreMathsAnswer({ correct: true, elapsedMs: elapsedMs ?? 0, answerMs, streakAfter: player.streak, finalRound }).total, hinted)
      : 0;
    return { playerId: player.id, nickname: player.nickname, attempt: player.attempt, correct, points, streak: player.streak, elapsedMs };
  });
  const fastest = attempts
    .filter((attempt) => attempt.correct && attempt.elapsedMs != null)
    .sort((a, b) => (a.elapsedMs ?? 0) - (b.elapsedMs ?? 0) || a.nickname.localeCompare(b.nickname))
    .slice(0, 4)
    .map((attempt) => ({ nickname: attempt.nickname, elapsedMs: attempt.elapsedMs ?? 0 }));
  return { question: question.question, answer: question.answer, fact: question.fact, id: question.id, attempts, fastest, hint: hintFits(question.answer, question.strict) };
}

export function buildKnowledgeAwards(room: GameRoom): Award[] {
  const awards: Award[] = [];
  const fastest = [...room.players].sort((a, b) => b.firsts - a.firsts || (a.fastestMs ?? 1e9) - (b.fastestMs ?? 1e9) || a.nickname.localeCompare(b.nickname))[0];
  if (fastest && fastest.firsts > 0) {
    awards.push({
      id: "fastest",
      title: "Fastest player",
      detail: fastest.firsts === 1 ? "First on 1 question" : `First on ${fastest.firsts} questions`,
      playerId: fastest.id,
      nickname: fastest.nickname,
    });
  }
  const quick = [...room.players].filter((player) => player.fastestMs != null).sort((a, b) => (a.fastestMs ?? 0) - (b.fastestMs ?? 0))[0];
  if (quick?.fastestMs != null) {
    awards.push({ id: "quick", title: "Quickest correct answer", detail: `${formatSeconds(quick.fastestMs)} seconds`, playerId: quick.id, nickname: quick.nickname });
  }
  return awards;
}

export function knowledgeCount(bank: KnowledgeQuestion[], difficulty: string, subject: string): number {
  return bank.filter((question) => question.level === difficulty && (subject === "mix" || question.subject === subject)).length;
}
