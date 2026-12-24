import type { WebSocket } from "ws";
import { TV_SPEAKER_ID, buildAwards, isMathsRoom, leaderboardRows, publicPlayers, revealPayload, speakerLabel, type GameRoom } from "../shared/engine.js";
import { buildMathAwards, mathsRevealPayload } from "../shared/maths-engine.js";
import { topicLabel } from "../shared/maths.js";
import { teamStandings } from "../shared/teams.js";
import type { LobbySnapshot, RevealAttempt, ServerMessage } from "../shared/protocol.js";
import { CATEGORIES } from "../shared/constants.js";
import { isKnowledgeRoom, buildKnowledgeAwards, knowledgeRevealPayload } from "../shared/knowledge-engine.js";
import { subjectLabel, type KnowledgeQuestion } from "../shared/knowledge.js";

export interface SocketMeta {
  playerId: string | null;
  code: string | null;
  hits: number[];
  tv: boolean;
}

export interface TvClipFiles {
  word: { file: string; durationMs: number };
  slow: { file: string; durationMs: number };
  sentence: { file: string; durationMs: number };
  slowOk?: boolean;
}

export function tvWatching(sockets: Map<WebSocket, SocketMeta>, code: string): boolean {
  for (const meta of sockets.values()) {
    if (meta.tv && meta.code === code) return true;
  }
  return false;
}

export function snapshotForTv(room: GameRoom, now: number, watching: boolean): LobbySnapshot {
  return {
    code: room.code,
    phase: room.phase,
    settings: room.settings,
    players: publicPlayers(room),
    hostId: room.hostId,
    youId: "",
    countdownEndsAt: room.countdownEndsAt,
    serverNow: now,
    teams: teamStandings(room),
    tvWatching: watching,
    phaseEndsAt: room.phaseEndsAt,
    roundIndex: room.roundIndex,
    roundTotal: room.settings.rounds,
    paused: room.pausedAt != null,
    pausedBy: room.pausedBy,
    pausedAt: room.pausedAt,
  };
}

function categoryLabel(id: string): string {
  return CATEGORIES.find((entry) => entry.id === id)?.label ?? id;
}

export function spellingRevealForTv(room: GameRoom): {
  attempts: RevealAttempt[];
  word: string;
  sentence: string;
  accepted: string[];
  fastest: { nickname: string; elapsedMs: number }[];
} | null {
  const payload = revealPayload(room);
  if (!payload) return null;
  const opens = room.answerOpensAt ?? 0;
  const attempts = payload.attempts.map((attempt) => {
    const player = room.players.find((entry) => entry.id === attempt.playerId);
    const elapsedMs = player?.submitted ? Math.max(0, (player.submittedAt ?? opens) - opens) : null;
    return { ...attempt, elapsedMs };
  });
  const fastest = attempts
    .filter((attempt) => attempt.correct && attempt.elapsedMs != null)
    .sort((a, b) => (a.elapsedMs ?? 0) - (b.elapsedMs ?? 0) || a.nickname.localeCompare(b.nickname))
    .map((attempt) => ({ nickname: attempt.nickname, elapsedMs: attempt.elapsedMs ?? 0 }));
  return { ...payload, attempts, fastest };
}

function silentClips() {
  const silent = { url: "", durationMs: 0 };
  return { word: silent, slow: silent, sentence: silent };
}

export function tvRoundMessage(
  room: GameRoom,
  now: number,
  clips: TvClipFiles | undefined,
): ServerMessage | null {
  if (isKnowledgeRoom(room)) {
    if (!room.currentKnowledge || room.playAt == null || room.answerOpensAt == null || room.answerClosesAt == null) return null;
    const active = room.players.filter((player) => !player.waiting);
    return {
      type: "round",
      round: room.roundIndex,
      total: room.settings.rounds,
      final: room.roundIndex >= room.settings.rounds,
      categoryLabel: subjectLabel(room.settings.subject ?? "mix"),
      clips: silentClips(),
      playAt: room.playAt,
      answerOpensAt: room.answerOpensAt,
      answerClosesAt: room.answerClosesAt,
      serverNow: now,
      waiting: false,
      speak: false,
      speakerName: null,
      prompt: room.currentKnowledge.question,
      game: "knowledge",
      answered: active.filter((player) => player.submitted).length,
      answering: active.length,
    } as ServerMessage;
  }
  if (isMathsRoom(room)) {
    if (!room.currentMaths || room.playAt == null || room.answerOpensAt == null || room.answerClosesAt == null) return null;
    const active = room.players.filter((player) => !player.waiting);
    return {
      type: "round",
      round: room.roundIndex,
      total: room.settings.rounds,
      final: room.roundIndex >= room.settings.rounds,
      categoryLabel: topicLabel(room.settings.topic ?? "bodmas"),
      clips: silentClips(),
      playAt: room.playAt,
      answerOpensAt: room.answerOpensAt,
      answerClosesAt: room.answerClosesAt,
      serverNow: now,
      waiting: false,
      speak: false,
      speakerName: null,
      prompt: room.currentMaths.prompt,
      game: "maths",
      answered: active.filter((player) => player.submitted).length,
      answering: active.length,
    } as ServerMessage;
  }
  if (!room.current || room.playAt == null || room.answerOpensAt == null || room.answerClosesAt == null) return null;
  const speak = room.settings.speakerMode === "one" && room.settings.speakerId === TV_SPEAKER_ID;
  const playable = clips && speak
    ? {
        word: { url: `/audio/${clips.word.file}`, durationMs: clips.word.durationMs },
        slow: clips.slowOk === false
          ? { url: `/audio/${clips.word.file}`, durationMs: clips.word.durationMs }
          : { url: `/audio/${clips.slow.file}`, durationMs: clips.slow.durationMs },
        sentence: { url: `/audio/${clips.sentence.file}`, durationMs: clips.sentence.durationMs },
      }
    : silentClips();
  const active = room.players.filter((player) => !player.waiting);
  return {
    type: "round",
    round: room.roundIndex,
    total: room.settings.rounds,
    final: room.roundIndex >= room.settings.rounds,
    categoryLabel: categoryLabel(room.current.category),
    clips: playable,
    playAt: room.playAt,
    answerOpensAt: room.answerOpensAt,
    answerClosesAt: room.answerClosesAt,
    serverNow: now,
    waiting: false,
    speak,
    speakerName: speakerLabel(room),
    answered: active.filter((player) => player.submitted).length,
    answering: active.length,
  } as ServerMessage;
}

export function sendTvCatchup(
  socket: WebSocket,
  room: GameRoom,
  now: number,
  send: (socket: WebSocket, message: ServerMessage) => void,
  clips: TvClipFiles | undefined,
  watching: boolean,
  knowledgeBank: KnowledgeQuestion[] = [],
): void {
  send(socket, { type: "watching", code: room.code });
  send(socket, { type: "state", snapshot: snapshotForTv(room, now, watching) });
  if (room.phase === "listen" || room.phase === "answer") {
    const round = tvRoundMessage(room, now, clips);
    if (round) send(socket, round);
  } else if (room.phase === "reveal") {
    if (isKnowledgeRoom(room)) {
      const payload = knowledgeRevealPayload(room, knowledgeBank);
      if (payload) {
        send(socket, {
          type: "reveal",
          word: "",
          sentence: "",
          accepted: [],
          attempts: payload.attempts,
          you: null,
          serverNow: now,
          nextAt: room.phaseEndsAt ?? now,
          prompt: payload.question,
          knowledgeAnswer: payload.answer,
          fact: payload.fact,
          fastest: payload.fastest,
          game: "knowledge",
        });
      }
    } else if (isMathsRoom(room)) {
      const maths = mathsRevealPayload(room);
      if (maths) {
        send(socket, {
          type: "reveal",
          word: "",
          sentence: "",
          accepted: [],
          attempts: maths.attempts,
          you: null,
          serverNow: now,
          nextAt: room.phaseEndsAt ?? now,
          prompt: maths.prompt,
          answer: maths.answer,
          working: maths.working,
          fastest: maths.fastest,
          game: "maths",
        });
      }
    } else {
      const payload = spellingRevealForTv(room);
      if (payload) {
        send(socket, {
          type: "reveal",
          word: payload.word,
          sentence: payload.sentence,
          accepted: payload.accepted,
          attempts: payload.attempts,
          fastest: payload.fastest,
          you: null,
          serverNow: now,
          nextAt: room.phaseEndsAt ?? now,
        });
      }
    }
  } else if (room.phase === "leaderboard") {
    send(socket, {
      type: "leaderboard",
      rows: leaderboardRows(room),
      teams: teamStandings(room),
      serverNow: now,
      nextAt: room.phaseEndsAt ?? now,
      upcomingFinal: room.roundIndex === room.settings.rounds - 1,
    });
  } else if (room.phase === "podium") {
    send(socket, {
      type: "podium",
      rows: leaderboardRows(room),
      teams: teamStandings(room),
      awards: isKnowledgeRoom(room) ? buildKnowledgeAwards(room) : isMathsRoom(room) ? buildMathAwards(room) : buildAwards(room),
      words: room.history.map((item) => ({ word: item.word, sentence: item.sentence, accepted: item.accept })),
      serverNow: now,
      finaleStartsAt: room.finaleStartsAt ?? now,
      finaleEndsAt: room.finaleEndsAt ?? now,
      questions: isMathsRoom(room) ? room.mathHistory : undefined,
      knowledge: isKnowledgeRoom(room) ? room.knowledgeHistory : undefined,
      game: isKnowledgeRoom(room) ? "knowledge" : isMathsRoom(room) ? "maths" : "spelling",
      forfeit: room.forfeit,
    });
  }
}

export function fanoutTv(
  sockets: Map<WebSocket, SocketMeta>,
  room: GameRoom,
  send: (socket: WebSocket, message: ServerMessage) => void,
  message: ServerMessage,
): void {
  for (const [socket, meta] of sockets) {
    if (meta.tv && meta.code === room.code) send(socket, message);
  }
}

export function fanoutTvState(
  sockets: Map<WebSocket, SocketMeta>,
  room: GameRoom,
  now: number,
  send: (socket: WebSocket, message: ServerMessage) => void,
): void {
  const watching = tvWatching(sockets, room.code);
  const snapshot = snapshotForTv(room, now, watching);
  for (const [socket, meta] of sockets) {
    if (meta.tv && meta.code === room.code) send(socket, { type: "state", snapshot });
  }
}

export function notifyRoomGone(
  sockets: Map<WebSocket, SocketMeta>,
  code: string,
  send: (socket: WebSocket, message: ServerMessage) => void,
  message = "This room has ended.",
): void {
  for (const [socket, meta] of sockets) {
    if (meta.code === code) {
      send(socket, { type: "roomGone", message });
      meta.code = null;
      meta.tv = false;
      meta.playerId = null;
    }
  }
}

export function fallbackTvSpeaker(room: GameRoom, sockets: Map<WebSocket, SocketMeta>): boolean {
  if (room.settings.speakerMode !== "one" || room.settings.speakerId !== TV_SPEAKER_ID) return false;
  if (tvWatching(sockets, room.code)) return false;
  const host = room.players.find((player) => player.id === room.hostId && player.connected);
  room.settings.speakerId = host?.id ?? room.players.find((player) => player.connected)?.id ?? room.hostId;
  return true;
}
