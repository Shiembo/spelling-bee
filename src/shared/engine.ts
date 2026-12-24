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
import { hintedPoints, resetHints, usedHintThisRound } from "./hints.js";
import { assignSmallestTeam } from "./teams.js";
import { isGameId, isMathsTopic, type MathsQuestion } from "./maths.js";
import { isKnowledgePick, type KnowledgeQuestion } from "./knowledge.js";
import { comparePreference, seenCounts, type PlayHistory } from "./history.js";
import { applyDoubleItPoints, lockDoubleItForRound, playerDoubledThisRound, resetDoubleIt, shownDoublePoints } from "./double-it.js";
import { buildFunAwards, noteRoundRanks, noteWrongAttempt, resetAwardStats } from "./awards.js";
import { assignForfeit, type RoomForfeit } from "./forfeit-room.js";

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
  teamId: string | null;
  hintUsed: boolean;
  hintedRound: number | null;
  firsts: number;
  recentWords: string[];
  recentMaths: string[];
  recentKnowledge: string[];
  doubleItUsed: boolean;
  doubleItArmed: boolean;
  doubleItRound: number | null;
  doubleItPaid: boolean;
  worstRank: number | null;
  furthestMiss: { prompt: string; attempt: string; distance: number } | null;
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
  gameWordIds: string[];
  gameMathIds: string[];
  roundIndex: number;
  current: (WordEntry & { clips: ClipTiming }) | null;
  currentMaths: MathsQuestion | null;
  usedMathIds: string[];
  mathHistory: { prompt: string; answer: number; working: string }[];
  lastMathShape: string | null;
  currentKnowledge: KnowledgeQuestion | null;
  usedKnowledgeIds: string[];
  gameKnowledgeIds: string[];
  knowledgeHistory: { question: string; answer: string; fact: string }[];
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
  finaleStartsAt: number | null;
  finaleEndsAt: number | null;
  lastReactionAt: Record<string, number>;
  timesUpAt: number | null;
  forfeit: RoomForfeit | null;
  pausedAt: number | null;
  pausedBy: string;
  removedTokens: string[];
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
  finaleMs: number;
  timesUpMs?: number;
}

export const DEFAULT_TIMINGS: Timings = {
  countdownMs: 4000,
  listenPadMs: 700,
  revealMs: 7000,
  leaderboardMs: 6000,
  timesUpMs: 1200,
  preloadMs: 1600,
  readyGraceMs: 45_000,
  submitGraceMs: 350,
  disconnectGraceMs: 20_000,
  finaleMs: 12_000,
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
  game?: string;
  topic?: string;
  subject?: string;
}): RoomSettings | null {
  const difficulty = input.difficulty;
  const category = input.category;
  const rounds = Number(input.rounds ?? DEFAULT_ROUNDS);
  const game = input.game == null || input.game === "" ? "spelling" : input.game;
  const rawTopic = input.topic == null || input.topic === "" ? "mix" : input.topic;
  const topic = rawTopic === "mixed" ? "mix" : rawTopic;
  if (difficulty !== "easy" && difficulty !== "medium" && difficulty !== "hard") return null;
  const subject = input.subject == null || input.subject === "" ? "mix" : input.subject;
  if (!isGameId(game) || !isMathsTopic(topic) || !isKnowledgePick(subject)) return null;
  const allowed = new Set([
    "all", "animals", "fruitveg", "food", "places", "sport", "science",
    "space", "nature", "home", "jobs", "music", "christmas",
  ]);
  if (game === "spelling" && (!category || !allowed.has(category))) return null;
  if (!Number.isInteger(rounds) || rounds < MIN_ROUNDS || rounds > MAX_ROUNDS) return null;
  return {
    difficulty,
    category: (category && allowed.has(category) ? category : "all") as CategoryId,
    rounds,
    speakerMode: "everyone",
    speakerId: null,
    teamMode: false,
    teamCount: 2,
    game,
    topic,
    subject,
    forfeitsEnabled: true,
  };
}

export function isKnowledgeRoom(room: GameRoom): boolean {
  return room.settings.game === "knowledge";
}

export function isMathsRoom(room: GameRoom): boolean {
  return room.settings.game === "maths";
}

export function createRoom(code: string, host: EnginePlayer, settings: RoomSettings, now: number): GameRoom {
  return {
    code,
    hostId: host.id,
    phase: "lobby",
    settings,
    players: [host],
    usedWordIds: [],
    gameWordIds: [],
    gameMathIds: [],
    roundIndex: 0,
    current: null,
    currentMaths: null,
    usedMathIds: [],
    mathHistory: [],
    lastMathShape: null,
    currentKnowledge: null,
    usedKnowledgeIds: [],
    gameKnowledgeIds: [],
    knowledgeHistory: [],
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
    finaleStartsAt: null,
    finaleEndsAt: null,
    lastReactionAt: {},
    timesUpAt: null,
    forfeit: null,
    pausedAt: null,
    pausedBy: "",
    removedTokens: [],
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
    teamId: null,
    hintUsed: false,
    hintedRound: null,
    firsts: 0,
    recentWords: [],
    recentMaths: [],
    recentKnowledge: [],
    doubleItUsed: false,
    doubleItArmed: false,
    doubleItRound: null,
    doubleItPaid: false,
    worstRank: null,
    furthestMiss: null,
  };
}

export function attachHistory(player: EnginePlayer, history: PlayHistory): void {
  player.recentWords = history.words.slice();
  player.recentMaths = history.maths.slice();
  player.recentKnowledge = history.knowledge.slice();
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
  assignSmallestTeam(room, player.id);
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
  ensureSpeaker(room);
  maybeAdvanceFromAnswers(room, now, timings);
  maybeStartCountdown(room, now, timings);
}

export function transferHost(room: GameRoom): void {
  const next = room.players.find((player) => player.connected && player.id !== room.hostId)
    ?? room.players.find((player) => player.connected);
  if (next) room.hostId = next.id;
  ensureSpeaker(room);
}

export const TV_SPEAKER_ID = "tv";

export function ensureSpeaker(room: GameRoom): void {
  if (room.settings.speakerMode !== "one") return;
  if (room.settings.speakerId === TV_SPEAKER_ID) return;
  const current = room.players.find((player) => player.id === room.settings.speakerId && player.connected);
  if (current) return;
  const host = room.players.find((player) => player.id === room.hostId && player.connected);
  room.settings.speakerId = host?.id ?? room.players.find((player) => player.connected)?.id ?? room.hostId;
}

export function setSpeaker(room: GameRoom, actorId: string, mode: "everyone" | "one", playerId: string | undefined, now: number): string | null {
  if (room.hostId !== actorId) return "Only the host can change who reads the word.";
  if (room.phase !== "lobby" && room.phase !== "podium") return "That can change between games.";
  if (mode !== "everyone" && mode !== "one") return "That speaker choice is not valid.";
  room.settings.speakerMode = mode;
  if (mode === "everyone") {
    room.settings.speakerId = null;
  } else if (playerId === TV_SPEAKER_ID) {
    room.settings.speakerId = TV_SPEAKER_ID;
  } else {
    const chosen = room.players.find((player) => player.id === (playerId || room.hostId));
    if (!chosen) return "Choose someone in the room to read the word.";
    room.settings.speakerId = chosen.id;
  }
  room.updatedAt = now;
  return null;
}

export function speakerFor(room: GameRoom): EnginePlayer | null {
  if (room.settings.speakerMode !== "one") return null;
  ensureSpeaker(room);
  if (room.settings.speakerId === TV_SPEAKER_ID) return null;
  return room.players.find((player) => player.id === room.settings.speakerId) ?? null;
}

export function speakerLabel(room: GameRoom): string | null {
  if (room.settings.speakerMode !== "one") return null;
  if (room.settings.speakerId === TV_SPEAKER_ID) return "the TV";
  return speakerFor(room)?.nickname ?? null;
}

export function allowReaction(room: GameRoom, playerId: string, now: number): boolean {
  const previous = room.lastReactionAt[playerId];
  if (previous != null && now - previous < 1500) return false;
  room.lastReactionAt[playerId] = now;
  return true;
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
  for (const player of room.players) assignSmallestTeam(room, player.id);
  room.phase = "countdown";
  room.countdownEndsAt = now + timings.countdownMs;
  room.phaseEndsAt = room.countdownEndsAt;
  room.updatedAt = now;
}

export function wordsFor(bank: WordEntry[], settings: RoomSettings): WordEntry[] {
  return bank.filter((entry) => {
    if (entry.difficulty !== settings.difficulty) return false;
    if (settings.category !== "all" && entry.category !== settings.category) return false;
    return true;
  });
}

export function pickWord(
  bank: WordEntry[],
  settings: RoomSettings,
  used: string[],
  random: () => number = Math.random,
): WordEntry | null {
  return chooseWord(bank, settings, used, used, [], random);
}

export function chooseWord(
  bank: WordEntry[],
  settings: RoomSettings,
  roomUsed: string[],
  gameUsed: string[],
  histories: string[][],
  random: () => number = Math.random,
): WordEntry | null {
  const pool = wordsFor(bank, settings).filter((entry) => !gameUsed.includes(entry.id));
  if (pool.length === 0) return null;
  const seen = seenCounts(histories);
  const ranked = [...pool].sort((a, b) => comparePreference(a.id, b.id, seen, roomUsed));
  const best = ranked[0]!;
  const tied = ranked.filter((entry) => comparePreference(entry.id, best.id, seen, roomUsed) === 0);
  return tied[Math.floor(random() * tied.length)] ?? best;
}

export function rememberRoomWord(room: GameRoom, id: string): void {
  room.usedWordIds = room.usedWordIds.filter((item) => item !== id);
  room.usedWordIds.push(id);
  if (!room.gameWordIds.includes(id)) room.gameWordIds.push(id);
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
  rememberRoomWord(room, word.id);
  room.roundIndex += 1;
  room.phase = "listen";
  room.playAt = now + timings.preloadMs;
  const introMs = clips.wordMs + clips.sentenceMs + clips.wordMs + timings.listenPadMs;
  room.answerOpensAt = room.playAt + introMs;
  room.answerClosesAt = room.answerOpensAt + answerWindowMs(room.settings.difficulty);
  room.phaseEndsAt = room.answerOpensAt;
  room.countdownEndsAt = null;
  room.timesUpAt = null;
  room.updatedAt = now;
  room.history.push({
    word: word.word,
    sentence: word.sentence,
    accept: word.accept,
    category: word.category,
  });
  lockDoubleItForRound(room);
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

export function maybeAdvanceFromAnswers(room: GameRoom, now: number, timings: Timings = DEFAULT_TIMINGS): void {
  if (room.phase !== "answer") return;
  if (isMathsRoom(room) || isKnowledgeRoom(room)) return;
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
      player.score += applyDoubleItPoints(
        player,
        room.roundIndex,
        hintedPoints(scored.total, usedHintThisRound(room, player.id)),
        true,
      );
    } else {
      applyDoubleItPoints(player, room.roundIndex, 0, false);
      player.streak = 0;
      if (attempt) {
        const distance = editDistance(attempt, word.word);
        if (!player.closestMiss || distance < player.closestMiss.distance) {
          player.closestMiss = { word: word.word, attempt, distance };
        }
        noteWrongAttempt(player, word.word, attempt, distance);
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
    doubled: false,
    doublePaid: false,
  }));
  // Points for this round are score delta; recompute from stored attempt for display.
  const finalRound = room.roundIndex >= room.settings.rounds;
  const answerMs = answerWindowMs(room.settings.difficulty);
  const opens = room.answerOpensAt ?? 0;
  for (const attempt of attempts) {
    const player = room.players.find((entry) => entry.id === attempt.playerId);
    if (!player || !attempt.correct) continue;
    const elapsed = Math.max(0, (player.submittedAt ?? opens) - opens);
    attempt.points = shownDoublePoints(
      player,
      room.roundIndex,
      hintedPoints(scoreAnswer({
        correct: true,
        elapsedMs: elapsed,
        answerMs,
        streakAfter: player.streak,
        finalRound,
      }).total, usedHintThisRound(room, player.id)),
      true,
    );
    attempt.doubled = playerDoubledThisRound(player, room.roundIndex);
    attempt.doublePaid = Boolean(attempt.doubled && attempt.correct);
  }
  for (const attempt of attempts) {
    const player = room.players.find((entry) => entry.id === attempt.playerId);
    if (!player || attempt.correct) continue;
    attempt.doubled = playerDoubledThisRound(player, room.roundIndex);
    attempt.doublePaid = false;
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
    const rank = ranked.findIndex((entry) => entry.score === player.score) + 1;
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
  noteRoundRanks(room);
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
  return buildFunAwards(room);
}

export function openPodium(room: GameRoom, now: number, timings: Timings = DEFAULT_TIMINGS): void {
  finishLeaderboard(room);
  room.phase = "podium";
  room.phaseEndsAt = null;
  room.current = null;
  room.finaleStartsAt = now;
  room.finaleEndsAt = now + timings.finaleMs;
  assignForfeit(room);
  room.updatedAt = now;
}

export function skipFinale(room: GameRoom, playerId: string, now: number): string | null {
  if (room.hostId !== playerId) return "Only the host can skip the finale.";
  if (room.phase !== "podium") return "The finale is not on.";
  room.finaleEndsAt = now;
  room.updatedAt = now;
  return null;
}

export function resetForReplay(room: GameRoom, now: number): void {
  room.phase = "lobby";
  room.roundIndex = 0;
  room.current = null;
  room.currentMaths = null;
  room.currentKnowledge = null;
  room.gameWordIds = [];
  room.gameMathIds = [];
  room.gameKnowledgeIds = [];
  room.mathHistory = [];
  room.knowledgeHistory = [];
  room.lastMathShape = null;
  room.phaseEndsAt = null;
  room.answerOpensAt = null;
  room.answerClosesAt = null;
  room.playAt = null;
  room.countdownEndsAt = null;
  room.timesUpAt = null;
  room.history = [];
  room.previousRanks = {};
  room.readyWaitStartedAt = null;
  room.finaleStartsAt = null;
  room.finaleEndsAt = null;
  room.forfeit = null;
  room.pausedAt = null;
  room.pausedBy = "";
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
    player.firsts = 0;
    player.doubleItUsed = false;
    player.doubleItArmed = false;
    player.doubleItRound = null;
    player.doubleItPaid = false;
    player.worstRank = null;
    player.furthestMiss = null;
  }
  resetHints(room);
  resetDoubleIt(room);
  resetAwardStats(room);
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
  | { type: "autostart" }
  | { type: "times-up" };

export function tickRoom(room: GameRoom, now: number, timings: Timings = DEFAULT_TIMINGS): TickEvent[] {
  const events: TickEvent[] = [];
  room.updatedAt = Math.max(room.updatedAt, now);
  if (room.pausedAt != null) return events;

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
    const hold = timings.timesUpMs ?? 0;
    if (hold > 0 && room.timesUpAt == null) {
      room.timesUpAt = now;
      room.phaseEndsAt = now + hold;
      events.push({ type: "times-up" });
    } else if (hold <= 0 || now >= (room.phaseEndsAt ?? now)) {
      if (!isMathsRoom(room) && !isKnowledgeRoom(room)) revealRound(room, now, timings);
      events.push({ type: "reveal" });
    }
  }

  if (room.phase === "reveal" && room.phaseEndsAt != null && now >= room.phaseEndsAt) {
    openLeaderboard(room, now, timings);
    events.push({ type: "leaderboard" });
  }

  if (room.phase === "leaderboard" && room.phaseEndsAt != null && now >= room.phaseEndsAt) {
    finishLeaderboard(room);
    if (room.roundIndex >= room.settings.rounds) {
      openPodium(room, now, timings);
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
    teamId: player.teamId ?? null,
    hintUsed: Boolean(player.hintUsed),
    doubleItUsed: Boolean(player.doubleItUsed),
    doubleItArmed: Boolean(player.doubleItArmed),
  }));
}
