import {
  ANSWER_MAX,
  CODE_ALPHABET,
  CODE_LENGTH,
  DEFAULT_ROUNDS,
  MAX_PLAYERS,
  MAX_ROUNDS,
  MIN_ROUNDS,
  NICKNAME_MAX,
  type CategoryId,
  type Difficulty,
} from "./constants.js";
import { answersMatch, editDistance } from "./matching.js";
import type { Award, LeaderboardRow, Phase, RevealAttempt, RoomSettings } from "./protocol.js";
import { answerWindowMs, scoreAnswer } from "./scoring.js";

export interface WordEntry {
  id: string;
  word: string;
  sentence: string;
  accept: string[];
  category: string;
  difficulty: Difficulty;
}

export interface ClipTiming {
  wordMs: number;
  slowMs: number;
  sentenceMs: number;
}

export interface EnginePlayer {
  id: string;
  nickname: string;
  seatToken: string;
  ready: boolean;
  connected: boolean;
  score: number;
  streak: number;
  bestStreak: number;
  waiting: boolean;
  submitted: boolean;
  attempt: string;
  submittedAt: number | null;
  lastSeen: number;
  correctCount: number;
  fastestMs: number | null;
  closestMiss: { word: string; attempt: string; distance: number } | null;
}

export interface RoundRecord {
  word: string;
  sentence: string;
  accept: string[];
  category: string;
}

export interface GameRoom {
  code: string;
  hostId: string;
  phase: Phase;
  settings: RoomSettings;
  players: EnginePlayer[];
  usedWordIds: string[];
  roundIndex: number;
  current: (WordEntry & { clips: ClipTiming }) | null;
  phaseEndsAt: number | null;
  answerOpensAt: number | null;
  answerClosesAt: number | null;
  playAt: number | null;
  countdownEndsAt: number | null;
  history: RoundRecord[];
  previousRanks: Record<string, number>;
  createdAt: number;
  updatedAt: number;
  emptySince: number | null;
  readyWaitStartedAt: number | null;
}

export interface Timings {
  countdownMs: number;
  listenPadMs: number;
  revealMs: number;
  leaderboardMs: number;
  preloadMs: number;
  readyGraceMs: number;
  submitGraceMs: number;
  disconnectGraceMs: number;
}

export const DEFAULT_TIMINGS: Timings = {
  countdownMs: 4000,
  listenPadMs: 700,
  revealMs: 7000,
  leaderboardMs: 5500,
  preloadMs: 1600,
  readyGraceMs: 45_000,
  submitGraceMs: 350,
  disconnectGraceMs: 20_000,
};

export function makeCode(random: () => number = Math.random): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i++) {
    code += CODE_ALPHABET[Math.floor(random() * CODE_ALPHABET.length)];
  }
  return code;
}

export function cleanNickname(raw: string): string | null {
  const nickname = raw.trim().replace(/\s+/g, " ");
  if (nickname.length < 1 || nickname.length > NICKNAME_MAX) return null;
  if (!/^[\p{L}\p{N} .'-]+$/u.test(nickname)) return null;
  return nickname;
}

export function cleanSettings(input: {
  difficulty?: string;
  category?: string;
  rounds?: number;
}): RoomSettings | null {
  const difficulty = input.difficulty;
  const category = input.category;
  const rounds = Number(input.rounds ?? DEFAULT_ROUNDS);
  if (difficulty !== "easy" && difficulty !== "medium" && difficulty !== "hard") return null;
  const allowed = new Set([
    "all", "animals", "fruitveg", "food", "places", "sport", "science",
    "space", "nature", "home", "jobs", "music", "christmas",
  ]);
  if (!category || !allowed.has(category)) return null;
  if (!Number.isInteger(rounds) || rounds < MIN_ROUNDS || rounds > MAX_ROUNDS) return null;
  return { difficulty, category: category as CategoryId, rounds };
}

export function createRoom(code: string, host: EnginePlayer, settings: RoomSettings, now: number): GameRoom {
  return {
    code,
    hostId: host.id,
    phase: "lobby",
    settings,
    players: [host],
    usedWordIds: [],
    roundIndex: 0,
    current: null,
    phaseEndsAt: null,
    answerOpensAt: null,
    answerClosesAt: null,
    playAt: null,
    countdownEndsAt: null,
    history: [],
    previousRanks: {},
    createdAt: now,
    updatedAt: now,
    emptySince: null,
    readyWaitStartedAt: null,
  };
}

export function makePlayer(id: string, nickname: string, seatToken: string, now: number): EnginePlayer {
  return {
    id,
    nickname,
    seatToken,
    ready: false,
    connected: true,
    score: 0,
    streak: 0,
    bestStreak: 0,
    waiting: false,
    submitted: false,
    attempt: "",
    submittedAt: null,
    lastSeen: now,
    correctCount: 0,
    fastestMs: null,
    closestMiss: null,
  };
}

function activePlayers(room: GameRoom): EnginePlayer[] {
  return room.players.filter((player) => !player.waiting);
}

function connectedActive(room: GameRoom): EnginePlayer[] {
  return activePlayers(room).filter((player) => player.connected);
}

export function nicknameTaken(room: GameRoom, nickname: string, exceptId?: string): boolean {
  const key = nickname.toLowerCase();
  return room.players.some((player) => player.id !== exceptId && player.nickname.toLowerCase() === key);
}

export function addPlayer(room: GameRoom, player: EnginePlayer, now: number): string | null {
  if (room.players.length >= MAX_PLAYERS) return "This room is full.";
  if (nicknameTaken(room, player.nickname)) return "That nickname is already taken in this room.";
  if (room.phase !== "lobby" && room.phase !== "podium") player.waiting = true;
  room.players.push(player);
  room.updatedAt = now;
  room.emptySince = null;
  return null;
}

export function rejoinPlayer(room: GameRoom, seatToken: string, now: number): EnginePlayer | null {
  const player = room.players.find((entry) => entry.seatToken === seatToken);
  if (!player) return null;
  player.connected = true;
  player.lastSeen = now;
  room.updatedAt = now;
  room.emptySince = null;
  return player;
}

export function markDisconnected(room: GameRoom, playerId: string, now: number, timings: Timings = DEFAULT_TIMINGS): void {
  const player = room.players.find((entry) => entry.id === playerId);
  if (!player) return;
  player.connected = false;
  player.lastSeen = now;
  room.updatedAt = now;
  if (room.players.every((entry) => !entry.connected)) room.emptySince = now;
  if (room.hostId === playerId) transferHost(room);
  maybeAdvanceFromAnswers(room, now, timings);
  maybeStartCountdown(room, now, timings);
}

export function transferHost(room: GameRoom): void {
  const next = room.players.find((player) => player.connected && player.id !== room.hostId)
    ?? room.players.find((player) => player.connected);
  if (next) room.hostId = next.id;
}

export function setReady(room: GameRoom, playerId: string, ready: boolean, now: number, timings: Timings = DEFAULT_TIMINGS): string | null {
  if (room.phase !== "lobby") return "The game has already started.";
  const player = room.players.find((entry) => entry.id === playerId);
  if (!player) return "You are not in this room.";
  player.ready = ready;
  room.updatedAt = now;
  if (ready && room.readyWaitStartedAt == null) room.readyWaitStartedAt = now;
  maybeStartCountdown(room, now, timings);
  return null;
}

export function hostStart(room: GameRoom, playerId: string, now: number, timings: Timings = DEFAULT_TIMINGS): string | null {
  if (room.phase !== "lobby") return "The game has already started.";
  if (room.hostId !== playerId) return "Only the host can start early.";
  const readyConnected = connectedActive(room).filter((player) => player.ready);
  if (readyConnected.length === 0) return "At least one player needs to be ready.";
  beginCountdown(room, now, timings);
  return null;
}

function maybeStartCountdown(room: GameRoom, now: number, timings: Timings): void {
  if (room.phase !== "lobby") return;
  const connected = room.players.filter((player) => player.connected);
  if (connected.length === 0) return;
  if (connected.every((player) => player.ready)) beginCountdown(room, now, timings);
}

function beginCountdown(room: GameRoom, now: number, timings: Timings): void {
  room.phase = "countdown";
  room.countdownEndsAt = now + timings.countdownMs;
  room.phaseEndsAt = room.countdownEndsAt;
  room.updatedAt = now;
}

export function pickWord(
  bank: WordEntry[],
  settings: RoomSettings,
  used: string[],
  random: () => number = Math.random,
): WordEntry | null {
  const pool = bank.filter((entry) => {
    if (entry.difficulty !== settings.difficulty) return false;
    if (settings.category !== "all" && entry.category !== settings.category) return false;
    return true;
  });
  const unused = pool.filter((entry) => !used.includes(entry.id));
  if (unused.length === 0) return null;
  return unused[Math.floor(random() * unused.length)] ?? null;
}

export function beginRound(
  room: GameRoom,
  word: WordEntry,
  clips: ClipTiming,
  now: number,
  timings: Timings = DEFAULT_TIMINGS,
): void {
  for (const player of room.players) {
    player.waiting = false;
    player.submitted = false;
    player.attempt = "";
    player.submittedAt = null;
    player.ready = false;
  }
  room.current = { ...word, clips };
  room.usedWordIds.push(word.id);
  room.roundIndex += 1;
  room.phase = "listen";
  room.playAt = now + timings.preloadMs;
  const introMs = clips.wordMs + clips.sentenceMs + clips.wordMs + timings.listenPadMs;
  room.answerOpensAt = room.playAt + introMs;
  room.answerClosesAt = room.answerOpensAt + answerWindowMs(room.settings.difficulty);
  room.phaseEndsAt = room.answerOpensAt;
  room.countdownEndsAt = null;
  room.updatedAt = now;
  room.history.push({
    word: word.word,
    sentence: word.sentence,
    accept: word.accept,
    category: word.category,
  });
}

export function submitAnswer(
  room: GameRoom,
  playerId: string,
  text: string,
  now: number,
  timings: Timings = DEFAULT_TIMINGS,
): string | null {
  if (room.phase !== "answer" && room.phase !== "listen") return "Answers are closed.";
  if (room.answerOpensAt == null || room.answerClosesAt == null) return "Answers are closed.";
  if (now + 0 < room.answerOpensAt && room.phase === "listen") {
    // Allow a submit only once the answer window is open. Early taps are rejected.
    if (now < room.answerOpensAt) return "Wait until the word has been read.";
  }
  if (now > room.answerClosesAt + timings.submitGraceMs) return "Time is up.";
  const player = room.players.find((entry) => entry.id === playerId);
  if (!player) return "You are not in this room.";
  if (player.waiting) return "You will join from the next word.";
  if (player.submitted) return null;
  const cleaned = text.trim().slice(0, ANSWER_MAX);
  if (!cleaned) return "Type the spelling first.";
  player.submitted = true;
  player.attempt = cleaned;
  player.submittedAt = Math.min(now, room.answerClosesAt);
  player.lastSeen = now;
  room.updatedAt = now;
  maybeAdvanceFromAnswers(room, now, timings);
  return null;
}

function maybeAdvanceFromAnswers(room: GameRoom, now: number, timings: Timings = DEFAULT_TIMINGS): void {
  if (room.phase !== "answer") return;
  const contenders = activePlayers(room).filter((player) => player.connected || now - player.lastSeen < timings.disconnectGraceMs);
  if (contenders.length === 0) return;
  if (contenders.every((player) => player.submitted)) revealRound(room, now, timings);
}

export function revealRound(room: GameRoom, now: number, timings: Timings = DEFAULT_TIMINGS): void {
  if (!room.current || room.phase === "reveal" || room.phase === "leaderboard" || room.phase === "podium") return;
  const word = room.current;
  const finalRound = room.roundIndex >= room.settings.rounds;
  const answerMs = answerWindowMs(room.settings.difficulty);
  const opens = room.answerOpensAt ?? now;

  for (const player of activePlayers(room)) {
    const attempt = player.submitted ? player.attempt : "";
    const correct = player.submitted && answersMatch(attempt, word.word, word.accept);
    if (correct) {
      player.streak += 1;
      player.bestStreak = Math.max(player.bestStreak, player.streak);
      player.correctCount += 1;
      const elapsed = Math.max(0, (player.submittedAt ?? now) - opens);
      if (player.fastestMs == null || elapsed < player.fastestMs) player.fastestMs = elapsed;
      const scored = scoreAnswer({
        correct: true,
        elapsedMs: elapsed,
        answerMs,
        streakAfter: player.streak,
        finalRound,
      });
      player.score += scored.total;
    } else {
      player.streak = 0;
      if (attempt) {
        const distance = editDistance(attempt, word.word);
        if (!player.closestMiss || distance < player.closestMiss.distance) {
          player.closestMiss = { word: word.word, attempt, distance };
        }
      }
    }
  }

  room.phase = "reveal";
  room.phaseEndsAt = now + timings.revealMs;
  room.updatedAt = now;
}

export function revealPayload(room: GameRoom): { attempts: RevealAttempt[]; word: string; sentence: string; accepted: string[] } | null {
  if (!room.current) return null;
  const attempts = activePlayers(room).map((player) => ({
    playerId: player.id,
    nickname: player.nickname,
    attempt: player.attempt,
    correct: player.submitted && answersMatch(player.attempt, room.current!.word, room.current!.accept),
    points: 0,
    streak: player.streak,
  }));
  // Points for this round are score delta; recompute from stored attempt for display.
  const finalRound = room.roundIndex >= room.settings.rounds;
  const answerMs = answerWindowMs(room.settings.difficulty);
  const opens = room.answerOpensAt ?? 0;
  for (const attempt of attempts) {
    const player = room.players.find((entry) => entry.id === attempt.playerId);
    if (!player || !attempt.correct) continue;
    const elapsed = Math.max(0, (player.submittedAt ?? opens) - opens);
    attempt.points = scoreAnswer({
      correct: true,
      elapsedMs: elapsed,
      answerMs,
      streakAfter: player.streak,
      finalRound,
    }).total;
  }
  return {
    attempts,
    word: room.current.word,
    sentence: room.current.sentence,
    accepted: room.current.accept,
  };
}

export function rankedPlayers(room: GameRoom): EnginePlayer[] {
  return [...room.players].sort((a, b) => b.score - a.score || a.nickname.localeCompare(b.nickname));
}

export function leaderboardRows(room: GameRoom): LeaderboardRow[] {
  const ranked = rankedPlayers(room);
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

export function openLeaderboard(room: GameRoom, now: number, timings: Timings = DEFAULT_TIMINGS): LeaderboardRow[] {
  const rows = leaderboardRows(room);
  room.phase = "leaderboard";
  room.phaseEndsAt = now + timings.leaderboardMs;
  room.updatedAt = now;
  return rows;
}

export function finishLeaderboard(room: GameRoom): void {
  const rows = leaderboardRows(room);
  room.previousRanks = Object.fromEntries(rows.map((row) => [row.playerId, row.rank]));
}

export function buildAwards(room: GameRoom): Award[] {
  const awards: Award[] = [];
  const players = room.players.filter((player) => player.correctCount > 0 || player.closestMiss);
  const fastest = [...room.players]
    .filter((player) => player.fastestMs != null)
    .sort((a, b) => (a.fastestMs ?? 0) - (b.fastestMs ?? 0))[0];
  if (fastest && fastest.fastestMs != null) {
    awards.push({
      id: "fastest",
      title: "Fastest spelling",
      detail: `${(fastest.fastestMs / 1000).toFixed(1)} seconds on a correct word`,
      playerId: fastest.id,
      nickname: fastest.nickname,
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
  const close = [...room.players]
    .filter((player) => player.closestMiss && player.closestMiss.distance > 0 && player.closestMiss.distance <= 2)
    .sort((a, b) => (a.closestMiss?.distance ?? 9) - (b.closestMiss?.distance ?? 9))[0];
  if (close?.closestMiss) {
    awards.push({
      id: "close",
      title: "Closest miss",
      detail: `${close.closestMiss.attempt} for ${close.closestMiss.word}`,
      playerId: close.id,
      nickname: close.nickname,
    });
  }
  const perfect = room.players.find((player) => player.correctCount === room.settings.rounds && room.settings.rounds > 0);
  if (perfect) {
    awards.push({
      id: "perfect",
      title: "Clean sheet",
      detail: "Every word spelled correctly",
      playerId: perfect.id,
      nickname: perfect.nickname,
    });
  }
  void players;
  return awards.slice(0, 4);
}

export function openPodium(room: GameRoom, now: number): void {
  finishLeaderboard(room);
  room.phase = "podium";
  room.phaseEndsAt = null;
  room.current = null;
  room.updatedAt = now;
}

export function resetForReplay(room: GameRoom, now: number): void {
  room.phase = "lobby";
  room.roundIndex = 0;
  room.current = null;
  room.phaseEndsAt = null;
  room.answerOpensAt = null;
  room.answerClosesAt = null;
  room.playAt = null;
  room.countdownEndsAt = null;
  room.history = [];
  room.previousRanks = {};
  room.readyWaitStartedAt = null;
  room.updatedAt = now;
  for (const player of room.players) {
    player.ready = false;
    player.score = 0;
    player.streak = 0;
    player.bestStreak = 0;
    player.waiting = false;
    player.submitted = false;
    player.attempt = "";
    player.submittedAt = null;
    player.correctCount = 0;
    player.fastestMs = null;
    player.closestMiss = null;
  }
}

export function updateSettings(room: GameRoom, playerId: string, settings: RoomSettings, now: number): string | null {
  if (room.hostId !== playerId) return "Only the host can change the settings.";
  if (room.phase !== "lobby" && room.phase !== "podium") return "Settings can change between games.";
  room.settings = settings;
  room.updatedAt = now;
  return null;
}

export type TickEvent =
  | { type: "countdown" }
  | { type: "need-round" }
  | { type: "answer-open" }
  | { type: "reveal" }
  | { type: "leaderboard" }
  | { type: "podium" }
  | { type: "next-round" }
  | { type: "autostart" };

export function tickRoom(room: GameRoom, now: number, timings: Timings = DEFAULT_TIMINGS): TickEvent[] {
  const events: TickEvent[] = [];
  room.updatedAt = Math.max(room.updatedAt, now);

  if (room.phase === "lobby" && room.readyWaitStartedAt != null) {
    const connected = room.players.filter((player) => player.connected);
    const ready = connected.filter((player) => player.ready);
    if (ready.length > 0 && now - room.readyWaitStartedAt >= timings.readyGraceMs) {
      beginCountdown(room, now, timings);
      events.push({ type: "autostart" });
      events.push({ type: "countdown" });
    }
  }

  if (room.phase === "countdown" && room.countdownEndsAt != null && now >= room.countdownEndsAt) {
    events.push({ type: "need-round" });
  }

  if (room.phase === "listen" && room.answerOpensAt != null && now >= room.answerOpensAt) {
    room.phase = "answer";
    room.phaseEndsAt = room.answerClosesAt;
    events.push({ type: "answer-open" });
    maybeAdvanceFromAnswers(room, now, timings);
  }

  if (room.phase === "answer" && room.answerClosesAt != null && now >= room.answerClosesAt + timings.submitGraceMs) {
    revealRound(room, now, timings);
    events.push({ type: "reveal" });
  }

  if (room.phase === "reveal" && room.phaseEndsAt != null && now >= room.phaseEndsAt) {
    openLeaderboard(room, now, timings);
    events.push({ type: "leaderboard" });
  }

  if (room.phase === "leaderboard" && room.phaseEndsAt != null && now >= room.phaseEndsAt) {
    finishLeaderboard(room);
    if (room.roundIndex >= room.settings.rounds) {
      openPodium(room, now);
      events.push({ type: "podium" });
    } else {
      events.push({ type: "next-round" });
    }
  }

  // Drop players who never came back, but only between games or after a long absence in lobby.
  if (room.phase === "lobby" || room.phase === "podium") {
    room.players = room.players.filter((player) => player.connected || now - player.lastSeen < 10 * 60_000);
    if (!room.players.some((player) => player.id === room.hostId)) transferHost(room);
  }

  return events;
}

export function publicPlayers(room: GameRoom) {
  return room.players.map((player) => ({
    id: player.id,
    nickname: player.nickname,
    ready: player.ready,
    connected: player.connected,
    host: player.id === room.hostId,
    score: player.score,
    streak: player.streak,
    submitted: player.submitted,
    waiting: player.waiting,
  }));
}
