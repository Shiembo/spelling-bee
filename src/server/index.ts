import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { createReadStream, existsSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import {
  DEFAULT_TIMINGS,
  addPlayer,
  allowReaction,
  beginRound,
  buildAwards,
  cleanNickname,
  cleanSettings,
  createRoom,
  hostStart,
  leaderboardRows,
  makeCode,
  makePlayer,
  markDisconnected,
  chooseWord,
  attachHistory,
  publicPlayers,
  rejoinPlayer,
  resetForReplay,
  revealPayload,
  setReady,
  setSpeaker,
  skipFinale,
  speakerFor,
  speakerLabel,
  submitAnswer,
  tickRoom,
  transferHost,
  updateSettings,
  isMathsRoom,
  maybeAdvanceFromAnswers,
  type ClipTiming,
  type GameRoom,
  type Timings,
  type WordEntry,
} from "../shared/engine.js";
import {
  beginMathRound,
  mathsRevealPayload,
  maybeFinishMaths,
  revealMathRound,
  submitMathAnswer,
} from "../shared/maths-engine.js";
import { topicLabel } from "../shared/maths.js";
import { HISTORY_MESSAGE_MAX, cleanHistory } from "../shared/history.js";
import { MIN_ROUNDS } from "../shared/constants.js";
import { availableSubjects, hintFits, subjectLabel } from "../shared/knowledge.js";
import {
  beginKnowledgeRound,
  isKnowledgeRoom,
  knowledgeCount,
  knowledgeRevealPayload,
  maybeFinishKnowledge,
  revealKnowledgeRound,
  submitKnowledgeAnswer,
} from "../shared/knowledge-engine.js";
import { loadKnowledgeBank } from "./knowledge-load.js";
import { pauseRoom, removePlayer, restartRoom, resumeRoom, seatWasRemoved } from "../shared/host-controls.js";
import type { Difficulty } from "../shared/constants.js";
import type { ClientMessage, LobbySnapshot, RoomSettings, ServerMessage } from "../shared/protocol.js";
import { hintForRejoin, requestHint, resetHints } from "../shared/hints.js";
import { playDoubleIt } from "../shared/double-it.js";
import { setForfeitsEnabled, swapForfeit } from "../shared/forfeit-room.js";
import { pickTeam, setTeamMode, shuffleTeams, teamStandings } from "../shared/teams.js";
import { CATEGORIES } from "../shared/constants.js";
import { REACTIONS } from "../shared/protocol.js";
import {
  fallbackTvSpeaker,
  fanoutTv,
  fanoutTvState,
  notifyRoomGone,
  sendTvCatchup,
  tvRoundMessage,
  tvWatching,
  type SocketMeta,
  type TvClipFiles,
} from "./tv.js";

const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
const PORT = Number(process.env.PORT || 3000);
const TEST = process.env.HEARTHBEE_TEST === "1";

const timings: Timings = TEST
  ? {
      countdownMs: 800,
      listenPadMs: 200,
      revealMs: 900,
      leaderboardMs: 3500,
      preloadMs: 250,
      readyGraceMs: 2500,
      submitGraceMs: 200,
      disconnectGraceMs: 1500,
      finaleMs: 2400,
      timesUpMs: 400,
    }
  : DEFAULT_TIMINGS;

interface ManifestClip { file: string; durationMs: number }
interface ManifestWord {
  id: string;
  word: string;
  sentence: string;
  accept: string[];
  category: string;
  difficulty: Difficulty;
  heldOut?: boolean;
  slowOk?: boolean;
  clips: { word: ManifestClip; slow: ManifestClip; sentence: ManifestClip };
}

interface Manifest {
  words: Record<string, ManifestWord>;
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
  ".json": "application/json",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
};

function loadJson<T>(path: string): T {
  return JSON.parse(requireRead(path)) as T;
}

function requireRead(path: string): string {
  // sync read at boot only
  const { readFileSync } = requireFs();
  return readFileSync(path, "utf8");
}

function requireFs(): typeof import("node:fs") {
  return fsModule;
}

import * as fsModule from "node:fs";

const manifestPath = join(ROOT, "data", "audio-manifest.json");
const manifest: Manifest = existsSync(manifestPath)
  ? loadJson<Manifest>(manifestPath)
  : { words: {} };

const bank: WordEntry[] = Object.values(manifest.words)
  .filter((entry) => !entry.heldOut)
  .map((entry) => ({
    id: entry.id,
    word: entry.word,
    sentence: entry.sentence,
    accept: entry.accept ?? [],
    category: entry.category,
    difficulty: entry.difficulty,
  }));

const rooms = new Map<string, GameRoom>();
const sockets = new Map<WebSocket, SocketMeta>();

function now(): number {
  return Date.now();
}

function send(socket: WebSocket, message: ServerMessage): void {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

function snapshot(room: GameRoom, youId: string): LobbySnapshot {
  return {
    code: room.code,
    phase: room.phase,
    settings: room.settings,
    players: publicPlayers(room),
    hostId: room.hostId,
    youId,
    countdownEndsAt: room.countdownEndsAt,
    serverNow: now(),
    teams: teamStandings(room),
    tvWatching: tvWatching(sockets, room.code),
    phaseEndsAt: room.phaseEndsAt,
    roundIndex: room.roundIndex,
    roundTotal: room.settings.rounds,
    knowledgeSubjects: availableSubjects(knowledgeBank),
    paused: room.pausedAt != null,
    pausedBy: room.pausedBy,
    pausedAt: room.pausedAt,
  };
}

function broadcastState(room: GameRoom): void {
  for (const [socket, meta] of sockets) {
    if (meta.code === room.code && meta.playerId) send(socket, { type: "state", snapshot: snapshot(room, meta.playerId) });
  }
  fanoutTvState(sockets, room, now(), send);
}

function tvClips(room: GameRoom): TvClipFiles | undefined {
  if (!room.current) return undefined;
  const entry = manifest.words[room.current.id];
  if (!entry) return undefined;
  return { word: entry.clips.word, slow: entry.clips.slow, sentence: entry.clips.sentence, slowOk: entry.slowOk };
}

function sendTvRounds(room: GameRoom): void {
  const message = tvRoundMessage(room, now(), tvClips(room));
  if (message) fanoutTv(sockets, room, send, message);
}

function broadcast(room: GameRoom, message: ServerMessage): void {
  for (const [socket, meta] of sockets) {
    if (meta.code === room.code) send(socket, message);
  }
}

function categoryLabel(id: string): string {
  return CATEGORIES.find((entry) => entry.id === id)?.label ?? id;
}

const knownWordIds = new Set(bank.map((entry) => entry.id));
const knowledgeLoad = loadKnowledgeBank(ROOT, TEST);
if (knowledgeLoad.errors.length) console.log(`knowledge files: ${knowledgeLoad.errors.join("; ")}`);
const knowledgeBank = knowledgeLoad.questions;

function wordsAvailable(settings: { difficulty: string; category: string }): number {
  return bank.filter((entry) => {
    if (entry.difficulty !== settings.difficulty) return false;
    if (settings.category !== "all" && entry.category !== settings.category) return false;
    return true;
  }).length;
}

function capKnowledge(settings: RoomSettings): RoomSettings | null {
  if (settings.game !== "knowledge") return settings;
  const available = knowledgeCount(knowledgeBank, settings.difficulty, settings.subject ?? "mix");
  if (available < MIN_ROUNDS) return null;
  return { ...settings, rounds: Math.min(settings.rounds, available) };
}

function capSettings(settings: RoomSettings): RoomSettings | null {
  const available = wordsAvailable(settings);
  if (available < MIN_ROUNDS) return null;
  return { ...settings, rounds: Math.min(settings.rounds, available) };
}

function historyFor(raw: unknown) {
  return cleanHistory(raw, knownWordIds);
}

function clipTiming(word: WordEntry): ClipTiming {
  const entry = manifest.words[word.id];
  if (!entry) return { wordMs: TEST ? 200 : 900, slowMs: TEST ? 300 : 1400, sentenceMs: TEST ? 300 : 2400 };
  const scale = TEST ? 0.15 : 1;
  const slowMs = entry.slowOk === false ? entry.clips.word.durationMs : entry.clips.slow.durationMs;
  return {
    wordMs: Math.max(120, Math.round(entry.clips.word.durationMs * scale)),
    slowMs: Math.max(120, Math.round(slowMs * scale)),
    sentenceMs: Math.max(120, Math.round(entry.clips.sentence.durationMs * scale)),
  };
}

function roundMessage(room: GameRoom, playerId: string): ServerMessage | null {
  if (isKnowledgeRoom(room)) {
    if (!room.currentKnowledge || room.playAt == null || room.answerOpensAt == null || room.answerClosesAt == null) return null;
    const player = room.players.find((item) => item.id === playerId);
    const silent = { url: "", durationMs: 0 };
    return {
      type: "round",
      round: room.roundIndex,
      total: room.settings.rounds,
      final: room.roundIndex >= room.settings.rounds,
      categoryLabel: subjectLabel(room.settings.subject ?? "mix"),
      clips: { word: silent, slow: silent, sentence: silent },
      playAt: room.playAt,
      answerOpensAt: room.answerOpensAt,
      answerClosesAt: room.answerClosesAt,
      serverNow: now(),
      waiting: Boolean(player?.waiting),
      speak: false,
      speakerName: null,
      prompt: room.currentKnowledge.question,
      game: "knowledge",
      hintAvailable: hintFits(room.currentKnowledge.answer, room.currentKnowledge.strict),
    };
  }
  if (isMathsRoom(room)) {
    if (!room.currentMaths || room.playAt == null || room.answerOpensAt == null || room.answerClosesAt == null) return null;
    const player = room.players.find((item) => item.id === playerId);
    const silent = { url: "", durationMs: 0 };
    return {
      type: "round",
      round: room.roundIndex,
      total: room.settings.rounds,
      final: room.roundIndex >= room.settings.rounds,
      categoryLabel: topicLabel(room.settings.topic ?? "mix"),
      clips: { word: silent, slow: silent, sentence: silent },
      playAt: room.playAt,
      answerOpensAt: room.answerOpensAt,
      answerClosesAt: room.answerClosesAt,
      serverNow: now(),
      waiting: Boolean(player?.waiting),
      speak: false,
      speakerName: null,
      prompt: room.currentMaths.prompt,
      game: "maths",
    };
  }
  if (!room.current || room.playAt == null || room.answerOpensAt == null || room.answerClosesAt == null) return null;
  const entry = manifest.words[room.current.id];
  const player = room.players.find((item) => item.id === playerId);
  const speak = room.settings.speakerMode !== "one" || room.settings.speakerId === playerId;
  const silent = { url: "", durationMs: 0 };
  const clips = entry && speak
    ? {
        word: { url: `/audio/${entry.clips.word.file}`, durationMs: entry.clips.word.durationMs },
        slow: entry.slowOk === false
          ? { url: `/audio/${entry.clips.word.file}`, durationMs: entry.clips.word.durationMs }
          : { url: `/audio/${entry.clips.slow.file}`, durationMs: entry.clips.slow.durationMs },
        sentence: { url: `/audio/${entry.clips.sentence.file}`, durationMs: entry.clips.sentence.durationMs },
      }
    : { word: silent, slow: silent, sentence: silent };
  return {
    type: "round",
    round: room.roundIndex,
    total: room.settings.rounds,
    final: room.roundIndex >= room.settings.rounds,
    categoryLabel: categoryLabel(room.current.category),
    clips,
    playAt: room.playAt,
    answerOpensAt: room.answerOpensAt,
    answerClosesAt: room.answerClosesAt,
    serverNow: now(),
    waiting: Boolean(player?.waiting),
    speak,
    speakerName: speakerLabel(room),
  };
}

function rebroadcastRounds(room: GameRoom): void {
  if (room.phase !== "listen" && room.phase !== "answer") return;
  if ((isMathsRoom(room) || isKnowledgeRoom(room)) && room.phase !== "answer") return;
  for (const [socket, meta] of sockets) {
    if (meta.code === room.code && meta.playerId) {
      const message = roundMessage(room, meta.playerId);
      if (message) send(socket, message);
    }
  }
  sendTvRounds(room);
}

function startRound(room: GameRoom): void {
  if (isKnowledgeRoom(room)) {
    const question = beginKnowledgeRound(room, knowledgeBank, now(), timings);
    if (!question) {
      broadcast(room, { type: "error", code: "no-words", message: "A question could not be made for that choice." });
      room.phase = "lobby";
      broadcastState(room);
      return;
    }
    for (const [socket, meta] of sockets) {
      if (meta.code === room.code && meta.playerId) {
        const message = roundMessage(room, meta.playerId);
        if (message) send(socket, message);
      }
    }
    sendTvRounds(room);
    broadcastState(room);
    return;
  }
  if (isMathsRoom(room)) {
    const question = beginMathRound(room, now(), timings);
    if (!question) {
      broadcast(room, { type: "error", code: "no-words", message: "A question could not be made for that choice." });
      room.phase = "lobby";
      broadcastState(room);
      return;
    }
    for (const [socket, meta] of sockets) {
      if (meta.code === room.code && meta.playerId) {
        const message = roundMessage(room, meta.playerId);
        if (message) send(socket, message);
      }
    }
    sendTvRounds(room);
    broadcastState(room);
    return;
  }
  const forced = TEST && process.env.HEARTHBEE_FORCE_WORD
    ? bank.find((entry) => entry.word.toLowerCase() === process.env.HEARTHBEE_FORCE_WORD!.toLowerCase())
    : undefined;
  const word = forced ?? chooseWord(
    bank,
    room.settings,
    room.usedWordIds,
    room.gameWordIds,
    room.players.map((player) => player.recentWords),
  );
  if (!word) {
    broadcast(room, { type: "error", code: "no-words", message: "There are no words for that choice." });
    room.phase = "lobby";
    broadcastState(room);
    return;
  }
  beginRound(room, word, clipTiming(word), now(), timings);
  fallbackTvSpeaker(room, sockets);
  if (room.settings.speakerMode === "one") {
    const speaker = speakerFor(room);
    if (speaker) room.settings.speakerId = speaker.id;
  }
  for (const [socket, meta] of sockets) {
    if (meta.code === room.code && meta.playerId) {
      const message = roundMessage(room, meta.playerId);
      if (message) send(socket, message);
    }
  }
  sendTvRounds(room);
  broadcastState(room);
}

function knowledgeRevealMessage(room: GameRoom, playerId: string | null): ServerMessage | null {
  const payload = knowledgeRevealPayload(room, knowledgeBank);
  if (!payload) return null;
  const you = playerId ? payload.attempts.find((attempt) => attempt.playerId === playerId) ?? null : null;
  return {
    type: "reveal",
    word: "",
    sentence: "",
    accepted: [],
    attempts: payload.attempts,
    you,
    serverNow: now(),
    nextAt: room.phaseEndsAt ?? now(),
    prompt: payload.question,
    knowledgeAnswer: payload.answer,
    fact: payload.fact,
    fastest: payload.fastest,
    game: "knowledge",
    knowledgeId: payload.id,
  };
}

function emitReveal(room: GameRoom): void {
  if (isKnowledgeRoom(room)) {
    for (const [socket, meta] of sockets) {
      if (meta.code !== room.code || !meta.playerId) continue;
      const message = knowledgeRevealMessage(room, meta.playerId);
      if (message) send(socket, message);
    }
    const shown = knowledgeRevealMessage(room, null);
    if (shown) fanoutTv(sockets, room, send, shown);
    broadcastState(room);
    return;
  }
  if (isMathsRoom(room)) {
    const payload = mathsRevealPayload(room);
    if (!payload) return;
    for (const [socket, meta] of sockets) {
      if (meta.code !== room.code || !meta.playerId) continue;
      const you = payload.attempts.find((attempt) => attempt.playerId === meta.playerId) ?? null;
      send(socket, {
        type: "reveal",
        word: "",
        sentence: "",
        accepted: [],
        attempts: payload.attempts,
        you,
        serverNow: now(),
        nextAt: room.phaseEndsAt ?? now(),
        prompt: payload.prompt,
        answer: payload.answer,
        working: payload.working,
        fastest: payload.fastest,
        game: "maths",
        mathId: payload.prompt,
      });
    }
    fanoutTv(sockets, room, send, {
      type: "reveal",
      word: "",
      sentence: "",
      accepted: [],
      attempts: payload.attempts,
      you: null,
      serverNow: now(),
      nextAt: room.phaseEndsAt ?? now(),
      prompt: payload.prompt,
      answer: payload.answer,
      working: payload.working,
      fastest: payload.fastest,
      game: "maths",
    });
    broadcastState(room);
    return;
  }
  const payload = revealPayload(room);
  if (!payload) return;
  for (const [socket, meta] of sockets) {
    if (meta.code !== room.code || !meta.playerId) continue;
    const you = payload.attempts.find((attempt) => attempt.playerId === meta.playerId) ?? null;
    send(socket, {
      type: "reveal",
      word: payload.word,
      sentence: payload.sentence,
      accepted: payload.accepted,
      attempts: payload.attempts,
      you,
      serverNow: now(),
      nextAt: room.phaseEndsAt ?? now(),
      wordId: room.current?.id,
    });
  }
  fanoutTv(sockets, room, send, {
    type: "reveal",
    word: payload.word,
    sentence: payload.sentence,
    accepted: payload.accepted,
    attempts: payload.attempts,
    you: null,
    serverNow: now(),
    nextAt: room.phaseEndsAt ?? now(),
  });
  broadcastState(room);
}

function emitLeaderboard(room: GameRoom): void {
  broadcast(room, {
    type: "leaderboard",
    rows: leaderboardRows(room),
    teams: teamStandings(room),
    serverNow: now(),
    nextAt: room.phaseEndsAt ?? now(),
    upcomingFinal: room.roundIndex === room.settings.rounds - 1,
  });
  broadcastState(room);
}

function emitPodium(room: GameRoom): void {
  broadcast(room, {
    type: "podium",
    rows: leaderboardRows(room),
    teams: teamStandings(room),
    awards: buildAwards(room),
    words: room.history.map((item) => ({ word: item.word, sentence: item.sentence, accepted: item.accept })),
    serverNow: now(),
    finaleStartsAt: room.finaleStartsAt ?? now(),
    finaleEndsAt: room.finaleEndsAt ?? now(),
    questions: isMathsRoom(room) ? room.mathHistory : undefined,
    knowledge: isKnowledgeRoom(room) ? room.knowledgeHistory : undefined,
    game: isKnowledgeRoom(room) ? "knowledge" : isMathsRoom(room) ? "maths" : "spelling",
    forfeit: room.forfeit,
  });
  broadcastState(room);
}

function settleMaths(room: GameRoom): void {
  if (isKnowledgeRoom(room)) {
    const beforeKnowledge = room.phase;
    maybeFinishKnowledge(room, knowledgeBank, now(), timings);
    if (beforeKnowledge !== "reveal" && room.phase === "reveal") emitReveal(room);
    return;
  }
  if (!isMathsRoom(room)) return;
  const before = room.phase;
  maybeFinishMaths(room, now(), timings);
  if (before !== "reveal" && room.phase === "reveal") emitReveal(room);
}

function uniqueCode(): string {
  for (let i = 0; i < 20; i++) {
    const code = makeCode();
    if (!rooms.has(code)) return code;
  }
  return makeCode() + makeCode().slice(0, 1);
}

function rateOk(meta: { hits: number[] }): boolean {
  const t = now();
  meta.hits = meta.hits.filter((hit) => t - hit < 2000);
  if (meta.hits.length > 30) return false;
  meta.hits.push(t);
  return true;
}

function handle(socket: WebSocket, raw: string): void {
  const meta = sockets.get(socket);
  if (!meta) return;
  if (!rateOk(meta)) {
    send(socket, { type: "error", code: "rate", message: "Slow down a moment." });
    return;
  }
  let message: ClientMessage;
  try {
    message = JSON.parse(raw) as ClientMessage;
  } catch {
    send(socket, { type: "error", code: "bad-json", message: "That message could not be read." });
    return;
  }
  if (!message || typeof message.type !== "string") {
    send(socket, { type: "error", code: "bad-message", message: "That message could not be read." });
    return;
  }

  if (message.type === "ping") {
    send(socket, { type: "pong", t: message.t, serverNow: now() });
    return;
  }

  if (message.type === "watch") {
    const code = String(message.code ?? "").trim().toUpperCase();
    if (!/^[A-Z0-9]{4,6}$/.test(code)) {
      send(socket, { type: "error", code: "bad-code", message: "That code does not look right." });
      return;
    }
    const watched = rooms.get(code);
    if (!watched) {
      send(socket, { type: "error", code: "missing", message: "No game with that code. It may have expired." });
      return;
    }
    leaveCurrent(socket, false);
    meta.tv = true;
    meta.playerId = null;
    meta.code = code;
    sendTvCatchup(socket, watched, now(), send, tvClips(watched), true, knowledgeBank);
    broadcastState(watched);
    return;
  }

  if (message.type === "create") {
    const nickname = cleanNickname(String(message.nickname ?? ""));
    const settings = cleanSettings(message);
    if (!nickname) {
      send(socket, { type: "error", code: "nickname", message: "Use a nickname of 1 to 16 letters or numbers." });
      return;
    }
    if (!settings) {
      send(socket, { type: "error", code: "settings", message: "Those game settings are not valid." });
      return;
    }
    const maths = settings.game === "maths";
    const knowledge = settings.game === "knowledge";
    if (!maths && !knowledge && bank.length === 0) {
      send(socket, { type: "error", code: "no-audio", message: "The word audio is not ready on this server." });
      return;
    }
    const capped = maths || knowledge ? capKnowledge(settings) : capSettings(settings);
    if (!capped) {
      send(socket, { type: "error", code: "no-words", message: knowledge ? "There are not enough questions for that choice." : "There are not enough words for that choice." });
      return;
    }
    leaveCurrent(socket);
    const code = uniqueCode();
    const player = makePlayer(crypto.randomUUID(), nickname, crypto.randomUUID(), now());
    const history = historyFor(message.history);
    if (history) attachHistory(player, history);
    const room = createRoom(code, player, capped, now());
    room.settings.speakerId = null;
    rooms.set(code, room);
    meta.playerId = player.id;
    meta.code = code;
    send(socket, { type: "joined", seatToken: player.seatToken, playerId: player.id, code, rejoin: false });
    broadcastState(room);
    return;
  }

  if (message.type === "join") {
    const nickname = cleanNickname(String(message.nickname ?? ""));
    const code = String(message.code ?? "").trim().toUpperCase();
    if (!/^[A-Z0-9]{4,6}$/.test(code)) {
      send(socket, { type: "error", code: "bad-code", message: "That code does not look right." });
      return;
    }
    const room = rooms.get(code);
    if (!room) {
      send(socket, { type: "error", code: "missing", message: "No game with that code. It may have expired." });
      return;
    }
    if (message.seatToken) {
      if (seatWasRemoved(room, String(message.seatToken))) {
        send(socket, { type: "error", code: "removed", message: "The host removed you from this room. Join again with the code to play as a new player." });
        return;
      }
      const existing = rejoinPlayer(room, String(message.seatToken), now());
      if (existing) {
        leaveCurrent(socket, false);
        meta.playerId = existing.id;
        meta.code = code;
        send(socket, { type: "joined", seatToken: existing.seatToken, playerId: existing.id, code, rejoin: true });
        broadcastState(room);
        if (room.phase === "listen" || room.phase === "answer") {
          const round = roundMessage(room, existing.id);
          if (round) send(socket, round);
          const hint = hintForRejoin(room, existing.id);
          if (hint) send(socket, { type: "hint", ...hint });
        } else if (room.phase === "reveal") {
          if (isKnowledgeRoom(room)) {
            const message = knowledgeRevealMessage(room, existing.id);
            if (message) send(socket, message);
          } else if (isMathsRoom(room)) {
            const maths = mathsRevealPayload(room);
            if (maths) {
              send(socket, {
                type: "reveal",
                word: "",
                sentence: "",
                accepted: [],
                attempts: maths.attempts,
                you: maths.attempts.find((attempt) => attempt.playerId === existing.id) ?? null,
                serverNow: now(),
                nextAt: room.phaseEndsAt ?? now(),
                prompt: maths.prompt,
                answer: maths.answer,
                working: maths.working,
                fastest: maths.fastest,
                game: "maths",
                mathId: maths.prompt,
              });
            }
          } else {
            const payload = revealPayload(room);
            if (payload) {
              send(socket, {
                type: "reveal",
                word: payload.word,
                sentence: payload.sentence,
                accepted: payload.accepted,
                attempts: payload.attempts,
                you: payload.attempts.find((attempt) => attempt.playerId === existing.id) ?? null,
                serverNow: now(),
                nextAt: room.phaseEndsAt ?? now(),
                wordId: room.current?.id,
              });
            }
          }
        } else if (room.phase === "leaderboard") {
          send(socket, {
            type: "leaderboard",
            rows: leaderboardRows(room),
            teams: teamStandings(room),
            serverNow: now(),
            nextAt: room.phaseEndsAt ?? now(),
            upcomingFinal: room.roundIndex === room.settings.rounds - 1,
          });
        } else if (room.phase === "podium") {
          send(socket, {
            type: "podium",
            rows: leaderboardRows(room),
            teams: teamStandings(room),
            awards: buildAwards(room),
            words: room.history.map((item) => ({ word: item.word, sentence: item.sentence, accepted: item.accept })),
            serverNow: now(),
            finaleStartsAt: room.finaleStartsAt ?? now(),
            finaleEndsAt: room.finaleEndsAt ?? now(),
            questions: isMathsRoom(room) ? room.mathHistory : undefined,
            knowledge: isKnowledgeRoom(room) ? room.knowledgeHistory : undefined,
            game: isKnowledgeRoom(room) ? "knowledge" : isMathsRoom(room) ? "maths" : "spelling",
            forfeit: room.forfeit,
          });
        }
        return;
      }
    }
    if (!nickname) {
      send(socket, { type: "error", code: "nickname", message: "Use a nickname of 1 to 16 letters or numbers." });
      return;
    }
    const player = makePlayer(crypto.randomUUID(), nickname, crypto.randomUUID(), now());
    const history = historyFor(message.history);
    if (history) attachHistory(player, history);
    const problem = addPlayer(room, player, now());
    if (problem) {
      send(socket, { type: "error", code: problem.includes("full") ? "full" : "nickname-taken", message: problem });
      return;
    }
    leaveCurrent(socket, false);
    meta.playerId = player.id;
    meta.code = code;
    send(socket, { type: "joined", seatToken: player.seatToken, playerId: player.id, code, rejoin: false });
    if (player.waiting) send(socket, { type: "notice", message: isMathsRoom(room) || isKnowledgeRoom(room) ? "You are in. You will play from the next question." : "You are in. You will play from the next word." });
    broadcastState(room);
    return;
  }

  const room = meta.code ? rooms.get(meta.code) : undefined;
  const playerId = meta.playerId;
  if (!room || !playerId) {
    send(socket, { type: "error", code: "no-room", message: "Join a game first." });
    return;
  }

  if (message.type === "ready") {
    const problem = setReady(room, playerId, Boolean(message.ready), now(), timings);
    if (problem) send(socket, { type: "error", code: "ready", message: problem });
    else {
      broadcastState(room);
      if (room.phase === "countdown") broadcast(room, { type: "notice", message: "Starting." });
    }
    return;
  }

  if (message.type === "start") {
    const problem = hostStart(room, playerId, now(), timings);
    if (problem) send(socket, { type: "error", code: "start", message: problem });
    else broadcastState(room);
    return;
  }

  if (message.type === "submit") {
    if (room.pausedAt != null) {
      send(socket, { type: "error", code: "paused", message: "The game is paused." });
      return;
    }
    const before = room.phase;
    const problem = isKnowledgeRoom(room)
      ? submitKnowledgeAnswer(room, knowledgeBank, playerId, String(message.text ?? ""), now(), timings)
      : isMathsRoom(room)
        ? submitMathAnswer(room, playerId, String(message.text ?? ""), now(), timings)
        : submitAnswer(room, playerId, String(message.text ?? ""), now(), timings);
    if (problem) {
      send(socket, { type: "error", code: "submit", message: problem });
      return;
    }
    const player = room.players.find((entry) => entry.id === playerId);
    if (player?.submitted) broadcast(room, { type: "submitted", playerId, nickname: player.nickname });
    if (before !== "reveal" && room.phase === "reveal") emitReveal(room);
    else broadcastState(room);
    return;
  }

  if (message.type === "react") {
    const text = String(message.text ?? "").trim();
    if (!REACTIONS.includes(text as (typeof REACTIONS)[number])) return;
    if (room.phase !== "lobby" && room.phase !== "reveal" && room.phase !== "leaderboard" && room.phase !== "podium") return;
    const player = room.players.find((entry) => entry.id === playerId);
    if (!player) return;
    if (!allowReaction(room, playerId, now())) return;
    broadcast(room, { type: "reaction", playerId, nickname: player.nickname, text });
    return;
  }

  if (message.type === "setSpeaker") {
    const problem = setSpeaker(room, playerId, message.mode, message.playerId, now());
    if (problem) send(socket, { type: "error", code: "speaker", message: problem });
    else broadcastState(room);
    return;
  }

  if (message.type === "setTeamMode") {
    const problem = setTeamMode(room, playerId, Boolean(message.enabled), Number(message.count), now());
    if (problem) send(socket, { type: "error", code: "teams", message: problem });
    else broadcastState(room);
    return;
  }

  if (message.type === "pickTeam") {
    const problem = pickTeam(room, playerId, String(message.teamId ?? ""), now());
    if (problem) send(socket, { type: "error", code: "teams", message: problem });
    else broadcastState(room);
    return;
  }

  if (message.type === "shuffleTeams") {
    const problem = shuffleTeams(room, playerId, now());
    if (problem) send(socket, { type: "error", code: "teams", message: problem });
    else broadcastState(room);
    return;
  }

  if (message.type === "hint") {
    if (room.pausedAt != null) {
      send(socket, { type: "error", code: "paused", message: "The game is paused." });
      return;
    }
    const result = requestHint(room, playerId, now());
    if ("error" in result) send(socket, { type: "error", code: "hint", message: result.error });
    else {
      send(socket, { type: "hint", ...result.hint });
      broadcastState(room);
    }
    return;
  }

  if (message.type === "playDoubleIt") {
    const problem = playDoubleIt(room, playerId, now());
    if (problem) send(socket, { type: "error", code: "double-it", message: problem });
    else broadcastState(room);
    return;
  }

  if (message.type === "setForfeits") {
    const problem = setForfeitsEnabled(room, playerId, Boolean(message.enabled), now());
    if (problem) send(socket, { type: "error", code: "forfeits", message: problem });
    else broadcastState(room);
    return;
  }

  if (message.type === "nextForfeit") {
    const problem = swapForfeit(room, playerId, now());
    if (problem) send(socket, { type: "error", code: "forfeit", message: problem });
    else emitPodium(room);
    return;
  }

  if (message.type === "skipFinale") {
    const problem = skipFinale(room, playerId, now());
    if (problem) send(socket, { type: "error", code: "finale", message: problem });
    else emitPodium(room);
    return;
  }

  if (message.type === "playAgain") {
    if (room.hostId !== playerId) {
      send(socket, { type: "error", code: "host", message: "Only the host can start another game." });
      return;
    }
    if (room.phase !== "podium") return;
    const capped = isMathsRoom(room) || isKnowledgeRoom(room) ? capKnowledge(room.settings) : capSettings(room.settings);
    if (!capped) {
      send(socket, { type: "error", code: "no-words", message: "There are not enough words for that choice." });
      return;
    }
    room.settings = capped;
    resetForReplay(room, now());
    broadcastState(room);
    return;
  }

  if (message.type === "updateSettings") {
    const settings = cleanSettings(message);
    if (!settings) {
      send(socket, { type: "error", code: "settings", message: "Those game settings are not valid." });
      return;
    }
    const capped = settings.game === "maths" || settings.game === "knowledge" ? capKnowledge(settings) : capSettings(settings);
    if (!capped) {
      send(socket, { type: "error", code: "no-words", message: "There are not enough words for that choice." });
      return;
    }
    capped.speakerMode = room.settings.speakerMode;
    capped.speakerId = room.settings.speakerId;
    capped.teamMode = room.settings.teamMode;
    capped.teamCount = room.settings.teamCount;
    capped.forfeitsEnabled = room.settings.forfeitsEnabled;
    const previousGame = room.settings.game ?? "spelling";
    const problem = updateSettings(room, playerId, capped, now());
    if (problem) send(socket, { type: "error", code: "settings", message: problem });
    else {
      if ((capped.game ?? "spelling") !== previousGame) resetHints(room);
      broadcastState(room);
    }
    return;
  }

  if (message.type === "endGame") {
    if (room.hostId !== playerId) {
      send(socket, { type: "error", code: "host", message: "Only the host can do that." });
      return;
    }
    rooms.delete(room.code);
    notifyRoomGone(sockets, room.code, send, "The host ended the game");
    return;
  }

  if (message.type === "pause" || message.type === "resume" || message.type === "removePlayer" || message.type === "restartGame") {
    const problem = message.type === "pause"
      ? pauseRoom(room, playerId, now())
      : message.type === "resume"
        ? resumeRoom(room, playerId, now())
        : message.type === "restartGame"
          ? restartRoom(room, playerId, now())
          : removePlayer(room, playerId, String(message.playerId ?? ""), now());
    if (problem) {
      send(socket, { type: "error", code: "host", message: problem });
      return;
    }
    if (message.type === "removePlayer") {
      const targetId = String(message.playerId ?? "");
      for (const [other, otherMeta] of sockets) {
        if (otherMeta.code === room.code && otherMeta.playerId === targetId) {
          send(other, { type: "removed", message: "The host removed you from the room." });
          otherMeta.code = null;
          otherMeta.playerId = null;
        }
      }
      const beforeRemove = room.phase;
      settleMaths(room);
      if (room.phase === "answer" && !isMathsRoom(room) && !isKnowledgeRoom(room)) maybeAdvanceFromAnswers(room, now(), timings);
      if (beforeRemove !== "reveal" && room.phase === "reveal") emitReveal(room);
    }
    broadcastState(room);
    if (message.type === "resume" && (room.phase === "listen" || room.phase === "answer")) rebroadcastRounds(room);
    if (message.type === "restartGame") {
      for (const [other, otherMeta] of sockets) {
        if (otherMeta.code === room.code && otherMeta.playerId) send(other, { type: "state", snapshot: snapshot(room, otherMeta.playerId) });
      }
    }
    return;
  }

  if (message.type === "leave") {
    const code = meta.code;
    leaveCurrent(socket, true);
    const room = code ? rooms.get(code) : undefined;
    if (room) broadcastState(room);
  }
}

function leaveCurrent(socket: WebSocket, dropSeat = false): void {
  const meta = sockets.get(socket);
  if (!meta?.code) return;
  if (meta.tv) {
    const code = meta.code;
    meta.tv = false;
    meta.code = null;
    meta.playerId = null;
    const room = rooms.get(code);
    if (room) {
      fallbackTvSpeaker(room, sockets);
      broadcastState(room);
      if (room.phase === "listen" || room.phase === "answer") {
        rebroadcastRounds(room);
      }
    }
    return;
  }
  if (!meta.playerId) return;
  const room = rooms.get(meta.code);
  if (room) {
    if (dropSeat) {
      room.players = room.players.filter((player) => player.id !== meta.playerId);
      if (room.hostId === meta.playerId) transferHost(room);
    } else {
      markDisconnected(room, meta.playerId, now(), timings);
    }
    if (room.phase === "reveal") {
      // disconnect may have ended the round
    }
    settleMaths(room);
    broadcastState(room);
    if (room.players.length === 0) {
      notifyRoomGone(sockets, room.code, send);
      rooms.delete(room.code);
    }
    else rebroadcastRounds(room);
  }
  meta.code = null;
  meta.playerId = null;
}

async function serveAudio(req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, filePath: string): Promise<void> {
  const info = await stat(filePath);
  const size = info.size;
  const base = {
    "content-type": "audio/mpeg",
    "cache-control": "public, max-age=31536000, immutable",
    "accept-ranges": "bytes",
  };
  const range = req.headers.range;
  if (!range) {
    res.writeHead(200, { ...base, "content-length": String(size) });
    createReadStream(filePath).pipe(res);
    return;
  }
  const match = /^bytes=(\d*)-(\d*)$/.exec(range);
  if (!match) {
    res.writeHead(416, { ...base, "content-range": `bytes */${size}`, "content-length": "0" });
    res.end();
    return;
  }
  let start = match[1] ? Number(match[1]) : 0;
  let end = match[2] ? Number(match[2]) : size - 1;
  if (!match[1] && match[2]) {
    const suffix = Number(match[2]);
    start = Math.max(0, size - suffix);
    end = size - 1;
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end < start || start >= size) {
    res.writeHead(416, { ...base, "content-range": `bytes */${size}`, "content-length": "0" });
    res.end();
    return;
  }
  end = Math.min(end, size - 1);
  res.writeHead(206, {
    ...base,
    "content-range": `bytes ${start}-${end}/${size}`,
    "content-length": String(end - start + 1),
  });
  createReadStream(filePath, { start, end }).pipe(res);
}

async function serveStatic(urlPath: string, res: import("node:http").ServerResponse): Promise<void> {
  const clientRoot = existsSync(join(ROOT, "dist", "client")) ? join(ROOT, "dist", "client") : join(ROOT, "dist", "client");
  let relative = decodeURIComponent(urlPath.split("?")[0] || "/");
  if (relative === "/") relative = "/index.html";
  if (relative.startsWith("/j/")) relative = "/index.html";
  if (relative === "/tv" || relative === "/tv.html" || relative.startsWith("/tv/")) relative = "/tv.html";
  const safe = normalize(relative).replace(/^(\.\.(\/|\\|$))+/, "");
  const filePath = join(clientRoot, safe);
  if (!filePath.startsWith(clientRoot)) {
    res.writeHead(403).end("Forbidden");
    return;
  }
  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw new Error("not file");
    res.writeHead(200, {
      "content-type": MIME[extname(filePath)] ?? "application/octet-stream",
      "cache-control": filePath.endsWith(".html") ? "no-cache" : "public, max-age=31536000, immutable",
    });
    createReadStream(filePath).pipe(res);
  } catch {
    const index = join(clientRoot, "index.html");
    if (existsSync(index) && !extname(safe)) {
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" });
      createReadStream(index).pipe(res);
      return;
    }
    res.writeHead(404).end("Not found");
  }
}

const server = createServer(async (req, res) => {
  const url = req.url || "/";
  if (url === "/knowledge") {
    res.writeHead(200, { "content-type": "application/json; charset=utf-8", "cache-control": "no-cache" });
    res.end(JSON.stringify({ subjects: availableSubjects(knowledgeBank) }));
    return;
  }
  if (url === "/healthz") {
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
    res.end("ok");
    return;
  }
  if (url.startsWith("/audio/")) {
    const name = url.slice("/audio/".length).split("?")[0] || "";
    if (!/^[a-f0-9]{16,40}\.mp3$/.test(name)) {
      res.writeHead(404).end("Not found");
      return;
    }
    const filePath = join(ROOT, "data", "audio", name);
    if (!existsSync(filePath)) {
      res.writeHead(404).end("Not found");
      return;
    }
    await serveAudio(req, res, filePath);
    return;
  }
  await serveStatic(url, res);
});

const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 32_768 });

wss.on("connection", (socket) => {
  sockets.set(socket, { playerId: null, code: null, hits: [], tv: false });
  socket.on("message", (data) => {
    const raw = typeof data === "string" ? data : data.toString("utf8");
    const limit = raw.includes("\"create\"") || raw.includes("\"join\"") ? HISTORY_MESSAGE_MAX : 2000;
    if (raw.length > limit) {
      send(socket, { type: "error", code: "too-big", message: "That message is too long." });
      return;
    }
    handle(socket, raw);
  });
  socket.on("close", () => {
    leaveCurrent(socket, false);
    sockets.delete(socket);
  });
});

setInterval(() => {
  const t = now();
  for (const room of [...rooms.values()]) {
    const before = room.phase;
    const events = tickRoom(room, t, timings);
    for (const event of events) {
      if (event.type === "need-round" || event.type === "next-round") startRound(room);
      if (event.type === "reveal" && before !== "reveal") {
        if (isMathsRoom(room) && room.phase === "answer") revealMathRound(room, t, timings);
        if (isKnowledgeRoom(room) && room.phase === "answer") revealKnowledgeRound(room, knowledgeBank, t, timings);
        emitReveal(room);
      }
      if (event.type === "leaderboard") emitLeaderboard(room);
      if (event.type === "podium") emitPodium(room);
      if (event.type === "autostart" || event.type === "answer-open") broadcastState(room);
    }
    if (events.length) broadcastState(room);
    const idleFor = t - room.updatedAt;
    const emptyFor = room.emptySince ? t - room.emptySince : 0;
    if (emptyFor > 15 * 60_000 || idleFor > 2 * 60 * 60_000) {
      notifyRoomGone(sockets, room.code, send);
      rooms.delete(room.code);
    }
  }
}, TEST ? 50 : 100);

server.listen({ port: PORT, host: "::", ipv6Only: false }, () => {
  console.log(`hearthbee listening on ${PORT}`);
});

void readFile;
