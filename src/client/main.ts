import "./styles.css";
import "./fun-extras.css";
import QRCode from "qrcode";
import { CATEGORIES, DEFAULT_ROUNDS, DIFFICULTIES, type CategoryId, type Difficulty } from "../shared/constants";
import { markAttempt, spellingLine } from "../shared/matching";
import { REACTIONS, type Award, type LeaderboardRow, type LobbySnapshot, type RevealAttempt, type ServerMessage, type TeamStanding } from "../shared/protocol";
import { resultHeadline, teamHeadline } from "../shared/headline";
import { hintHtml } from "./hints-view";
import { teamLobbyHtml, teamOf, teamStandingsHtml } from "./teams-view";
import {
  audioNeedsTap,
  effectsAreMuted,
  haptic,
  htmlAudioUnlocked,
  isUnlocked,
  playClip,
  playWasBlocked,
  preload,
  setEffectsMuted,
  speechIsPlaying,
  stopSpeech,
  tone,
  unlockAudio,
} from "./audio";
import {
  bindMathPad,
  gamePickerHtml,
  isMathsSettings,
  mathsCreateHint,
  mathsLobbyNote,
  mathsPlayAgainHtml,
  mathsPodiumRecap,
  mathsRevealHtml,
  mathsRoundHtml,
  mathsTopicHtml,
} from "./maths";
import type { GameId, MathsTopic } from "../shared/maths";
import { avatarHtml, beeSvg, fitLogo, logoSvg } from "./bee";
import { readStored, removeStored, writeStored } from "./storage";
import { sceneHtml } from "./scene";
import { castPanelHtml, castSupportedHere, displayAvailable, reconnectCast, startCast, viewerDevice } from "./cast";
import {
  hostName,
  lobbyStatus,
  paintStatusClock,
  scoresCountdownLabel,
  secondsLeft,
  waitingLine,
  type StatusModel,
} from "./status";
import { historyPayload, rememberReveal } from "./history";
import {
  isKnowledgeSettings,
  knowledgeLobbyNote,
  knowledgePodiumRecap,
  knowledgeRevealHtml,
  knowledgeRoundHtml,
  knowledgeSubjectHtml,
} from "./knowledge";
import type { KnowledgePick } from "../shared/knowledge";
import { GAME_NAME } from "../shared/brand";
import { doubleItCardHtml, doubleItRevealHtml, doubleItRoundBanner } from "./double-it-view";
import { forfeitCardHtml, forfeitLobbyHtml, type ForfeitView } from "./forfeit-view";

type Screen = "home" | "create" | "join" | "room";

interface RoundView {
  round: number;
  total: number;
  final: boolean;
  categoryLabel: string;
  clips: { word: { url: string; durationMs: number }; slow: { url: string; durationMs: number }; sentence: { url: string; durationMs: number } };
  playAt: number;
  answerOpensAt: number;
  answerClosesAt: number;
  waiting: boolean;
  speak: boolean;
  speakerName: string | null;
  prompt?: string;
  game?: GameId;
  hintAvailable?: boolean;
}

const app = document.querySelector<HTMLDivElement>("#app")!;
const state = {
  screen: "home" as Screen,
  nickname: readStored("whizzlebee.nickname", "hearthbee.nickname") ?? "",
  difficulty: "medium" as Difficulty,
  category: "all" as CategoryId,
  game: "spelling" as GameId,
  topic: "mix" as MathsTopic,
  subject: "mix" as KnowledgePick,
  knowledgeSubjects: [] as { id: string; label: string }[],
  rounds: DEFAULT_ROUNDS,
  joinCode: "",
  error: "",
  notice: "",
  snapshot: null as LobbySnapshot | null,
  seatToken: "",
  playerId: "",
  code: "",
  round: null as RoundView | null,
  reveal: null as null | { word: string; sentence: string; accepted: string[]; attempts: RevealAttempt[]; you: RevealAttempt | null; nextAt: number; prompt?: string; answer?: number; working?: string; fastest?: { nickname: string; elapsedMs: number }[]; game?: GameId; knowledgeAnswer?: string; fact?: string },
  board: null as LeaderboardRow[] | null,
  podium: null as null | { rows: LeaderboardRow[]; teams: TeamStanding[]; awards: Award[]; words: { word: string; sentence: string; accepted: string[] }[]; finaleStartsAt: number; finaleEndsAt: number; questions?: { prompt: string; answer: number; working: string }[]; knowledge?: { question: string; answer: string; fact: string }[]; game?: GameId; forfeit?: ForfeitView | null },
  teams: [] as TeamStanding[],
  hint: null as null | { firstLetter: string; length: number; round: number },
  submittedNames: [] as string[],
  clockOffset: 0,
  hearFailed: false,
  playing: false,
  reactions: [] as string[],
  seenPlayers: 0,
  lastTickSecond: -1,
  finaleBeat: -1,
  finaleStage: -1,
  lastPhase: "",
  optionsOpen: false,
  upcomingFinal: false,
  nextAt: null as number | null,
  lastHostId: "",
  roomClosed: "",
  pendingSubmit: null as null | { code: string; round: number; answerOpensAt: number; text: string },
  hostPanel: false,
  hostConfirm: "" as "" | "restart" | string,
  lastPaused: false,
  leaving: false,
  lastAnnounce: "",
  shownSecond: -1,
  castOpen: false,
  castReady: false,
  castStatus: "",
  connecting: false,
  pendingAction: null as null | { type: "create"; nickname: string; difficulty: Difficulty; category: CategoryId; rounds: number; game?: GameId; topic?: MathsTopic } | { type: "join"; code: string; nickname: string },
};

let socket: WebSocket | null = null;
let reconnectTimer = 0;
let connectWatch = 0;
let pingTimer = 0;
let submitRetry = 0;
let playToken = 0;
let seatReady = false;
let holdRejoin = false;
let heldJoin: object | null = null;

function serverNow(): number {
  if (state.snapshot?.paused && state.snapshot.pausedAt != null) return state.snapshot.pausedAt;
  return Date.now() + state.clockOffset;
}

function connect(): void {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  socket = new WebSocket(`${proto}://${location.host}/ws`);
  socket.addEventListener("open", () => {
    window.clearTimeout(connectWatch);
    if (state.error.startsWith("Could not connect")) state.error = "";
    const queued = state.pendingAction;
    state.connecting = false;
    state.pendingAction = null;
    const saved = readSeat();
    const linkCode = codeFromLocation();
    if (queued) {
      send(queued);
    } else if (saved && (!linkCode || linkCode === saved.code)) {
      const join = { type: "join", code: saved.code, nickname: saved.nickname, seatToken: saved.token, history: historyPayload() };
      if (holdRejoin) heldJoin = join;
      else send(join);
    } else if (linkCode && state.screen === "home") {
      state.joinCode = linkCode;
      state.screen = "join";
    }
    render();
    startPing();
  });
  socket.addEventListener("message", (event) => onMessage(JSON.parse(String(event.data)) as ServerMessage));
  socket.addEventListener("close", () => {
    socket = null;
    seatReady = false;
    window.clearTimeout(pingTimer);
    window.clearTimeout(reconnectTimer);
    reconnectTimer = window.setTimeout(connect, 700);
    if (state.snapshot) {
      state.notice = "Reconnecting…";
      render();
    }
  });
}

function startPing(): void {
  window.clearTimeout(pingTimer);
  pingTimer = window.setTimeout(ping, 4000);
}

function ping(): void {
  if (socket?.readyState === 1) send({ type: "ping", t: Date.now() });
  startPing();
}

function pendingMatchesRound(): boolean {
  const pending = state.pendingSubmit;
  return Boolean(
    pending
    && state.code === pending.code
    && state.snapshot?.phase === "answer"
    && state.round
    && state.round.round === pending.round
    && state.round.answerOpensAt === pending.answerOpensAt,
  );
}

function clearPendingIfStale(): void {
  if (state.pendingSubmit && !pendingMatchesRound()) state.pendingSubmit = null;
  if (!state.pendingSubmit) window.clearTimeout(submitRetry);
}

function flushPendingSubmit(): void {
  clearPendingIfStale();
  const pending = state.pendingSubmit;
  if (!pending || !seatReady || socket?.readyState !== 1) return;
  if (you()?.submitted) {
    state.pendingSubmit = null;
    window.clearTimeout(submitRetry);
    return;
  }
  socket.send(JSON.stringify({ type: "submit", text: pending.text }));
  window.clearTimeout(submitRetry);
  submitRetry = window.setTimeout(() => {
    flushPendingSubmit();
  }, 700);
}

function send(message: object): void {
  if (socket?.readyState === 1) {
    socket.send(JSON.stringify(message));
    return;
  }
  const type = (message as { type?: string }).type;
  if (type !== "create" && type !== "join") return;
  if ((message as { seatToken?: string }).seatToken) return;
  state.pendingAction = message as NonNullable<typeof state.pendingAction>;
  state.connecting = true;
  state.error = "";
  render();
  watchConnect();
  if (!socket || socket.readyState === 3) connect();
}

function watchConnect(): void {
  window.clearTimeout(connectWatch);
  connectWatch = window.setTimeout(() => {
    if (socket?.readyState === 1) return;
    state.connecting = false;
    state.error = "Could not connect. Check the connection and try again.";
    render();
  }, 8000);
}

function retryConnect(): void {
  const queued = state.pendingAction;
  state.error = "";
  state.connecting = true;
  render();
  if (!socket || socket.readyState === 3) connect();
  if (queued && socket?.readyState === 1) {
    state.pendingAction = null;
    state.connecting = false;
    send(queued);
    return;
  }
  watchConnect();
}

function readSeat(): { code: string; token: string; nickname: string } | null {
  try {
    return JSON.parse(readStored("whizzlebee.seat", "hearthbee.seat") || "null");
  } catch {
    return null;
  }
}

function saveSeat(): void {
  if (!state.code || !state.seatToken) return;
  writeStored("whizzlebee.seat", JSON.stringify({ code: state.code, token: state.seatToken, nickname: state.nickname }));
  writeStored("whizzlebee.nickname", state.nickname);
}

function clearSeat(): void {
  removeStored("whizzlebee.seat", "hearthbee.seat");
}

function codeFromLocation(): string {
  const path = location.pathname.match(/^\/j\/([A-Za-z0-9]+)/);
  if (path?.[1]) return path[1].toUpperCase();
  const query = new URLSearchParams(location.search).get("code");
  return query ? query.toUpperCase() : "";
}

function onMessage(message: ServerMessage): void {
  if (message.type === "pong") {
    const rtt = Date.now() - message.t;
    state.clockOffset = message.serverNow - (message.t + rtt / 2);
    return;
  }
  if (message.type === "error") {
    state.error = message.message;
    state.connecting = false;
    render();
    return;
  }
  if (message.type === "notice") {
    state.notice = message.message;
    render();
    return;
  }
  if (message.type === "removed") {
    stopSpeech();
    clearSeat();
    state.snapshot = null;
    state.round = null;
    state.reveal = null;
    state.board = null;
    state.podium = null;
    state.pendingSubmit = null;
    state.screen = "home";
    state.error = message.message || "The host removed you from the room.";
    history.replaceState(null, "", "/");
    render();
    return;
  }
  if (message.type === "roomGone") {
    if (state.leaving || (state.screen === "home" && !state.snapshot)) {
      state.leaving = false;
      return;
    }
    const ended = message.message || "This room has ended.";
    state.snapshot = null;
    state.round = null;
    state.reveal = null;
    state.board = null;
    state.podium = null;
    state.pendingSubmit = null;
    state.hostPanel = false;
    clearSeat();
    stopSpeech();
    if (ended === "The host ended the game") {
      state.screen = "home";
      state.roomClosed = "";
      state.error = ended;
      history.replaceState(null, "", "/");
    } else {
      state.roomClosed = ended;
      state.screen = "room";
    }
    render();
    return;
  }
  if (message.type === "joined") {
    state.seatToken = message.seatToken;
    state.playerId = message.playerId;
    state.code = message.code;
    state.screen = "room";
    state.error = "";
    state.connecting = false;
    state.pendingAction = null;
    seatReady = true;
    saveSeat();
    history.replaceState(null, "", `/j/${message.code}`);
    flushPendingSubmit();
    render();
    return;
  }
  if (message.type === "state") {
    const previousHost = state.snapshot?.hostId ?? state.lastHostId;
    state.snapshot = message.snapshot;
    state.roomClosed = "";
    if (previousHost && message.snapshot.hostId !== previousHost) {
      const host = message.snapshot.players.find((player) => player.id === message.snapshot.hostId);
      state.notice = host ? `${host.nickname} is the host now.` : "The host left.";
    }
    state.lastHostId = message.snapshot.hostId;
    state.teams = message.snapshot.teams ?? [];
    state.clockOffset = message.snapshot.serverNow - Date.now();
    state.game = message.snapshot.settings.game ?? "spelling";
    state.topic = message.snapshot.settings.topic ?? "mix";
    state.subject = (message.snapshot.settings.subject as KnowledgePick | undefined) ?? "mix";
    if (message.snapshot.knowledgeSubjects) state.knowledgeSubjects = message.snapshot.knowledgeSubjects;
    state.difficulty = message.snapshot.settings.difficulty;
    state.category = message.snapshot.settings.category;
    if (message.snapshot.phase === "lobby" || message.snapshot.phase === "countdown") {
      state.round = null;
      state.reveal = null;
      state.board = null;
      if (message.snapshot.phase === "lobby") state.podium = null;
    }
    if (message.snapshot.phase !== "lobby" && message.snapshot.phase !== "countdown") {
      if (state.notice === "Starting.") state.notice = "";
    }
    if (message.snapshot.players.length > state.seenPlayers && state.seenPlayers > 0) tone("join");
    state.seenPlayers = message.snapshot.players.length;
    if (message.snapshot.paused) stopSpeech();
    if (state.lastPaused && !message.snapshot.paused && message.snapshot.phase === "listen" && state.round && state.round.game !== "maths" && state.round.game !== "knowledge") {
      void beginRoundAudio(state.round);
    }
    state.lastPaused = Boolean(message.snapshot.paused);
    if (message.snapshot.phase === "countdown" && state.lastPhase !== "countdown" && !message.snapshot.paused) tone("countdown");
    state.lastPhase = message.snapshot.phase;
    if (you()?.submitted) state.pendingSubmit = null;
    else flushPendingSubmit();
    clearPendingIfStale();
    render();
    return;
  }
  if (message.type === "round") {
    const sameRound = Boolean(
      state.round
      && state.round.round === message.round
      && state.round.answerOpensAt === message.answerOpensAt,
    );
    const becameSpeaker = message.speak && !state.round?.speak;
    state.round = message;
    state.reveal = null;
    state.board = null;
    state.podium = null;
    state.upcomingFinal = false;
    if (!sameRound) {
      state.submittedNames = [];
      state.hearFailed = false;
      state.lastTickSecond = -1;
      state.hint = null;
      state.pendingSubmit = null;
    }
    state.notice = message.waiting ? "You will play from the next word." : "";
    render();
    if ((!sameRound || becameSpeaker) && message.game !== "maths" && message.game !== "knowledge") void beginRoundAudio(message);
    return;
  }
  if (message.type === "submitted") {
    if (!state.submittedNames.includes(message.nickname)) state.submittedNames.push(message.nickname);
    render();
    return;
  }
  if (message.type === "reveal") {
    rememberReveal(message);
    stopSpeech();
    state.reveal = message;
    state.nextAt = message.nextAt;
    state.board = null;
    if (message.you?.correct) {
      tone(message.you.streak >= 2 ? "streak" : "good");
      haptic(20);
    } else {
      tone("bad");
      haptic([20, 40, 20]);
    }
    if (message.attempts.some((attempt) => attempt.doubled)) tone("double");
    render();
    return;
  }
  if (message.type === "leaderboard") {
    state.board = message.rows;
    state.teams = message.teams ?? [];
    state.reveal = null;
    state.nextAt = message.nextAt;
    state.upcomingFinal = message.upcomingFinal;
    const mine = message.rows.find((row) => row.playerId === state.playerId);
    if (mine && mine.rank < mine.previousRank) tone("rank");
    render();
    return;
  }
  if (message.type === "podium") {
    state.podium = message;
    state.teams = message.teams ?? [];
    state.board = null;
    state.round = null;
    state.finaleBeat = -1;
    state.finaleStage = -1;
    render();
    return;
  }
  if (message.type === "hint") {
    state.hint = { firstLetter: message.firstLetter, length: message.length, round: message.round };
    render();
    return;
  }
  if (message.type === "reaction") {
    state.reactions.push(`${message.nickname}: ${message.text}`);
    render();
    window.setTimeout(() => {
      state.reactions.shift();
      render();
    }, 2200);
  }
}

async function beginRoundAudio(round: RoundView): Promise<void> {
  const token = ++playToken;
  await preload([round.clips.word, round.clips.sentence, round.clips.slow]);
  if (token !== playToken || round.waiting) return;
  if (!round.speak) return;
  const wait = round.playAt - serverNow();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  if (token !== playToken) return;
  await playSequence(round, token);
}

async function playSequence(round: RoundView, token: number): Promise<void> {
  const steps = [round.clips.word.url, round.clips.sentence.url, round.clips.word.url];
  const first = playClip(steps[0]!);
  state.playing = true;
  state.hearFailed = false;
  render();
  let ok = await first;
  for (const url of steps.slice(1)) {
    if (!ok || token !== playToken) break;
    await new Promise((resolve) => setTimeout(resolve, 280));
    if (token !== playToken) return;
    ok = await playClip(url);
  }
  if (token !== playToken) return;
  state.playing = false;
  if (!ok) state.hearFailed = true;
  render();
}

function you() {
  return state.snapshot?.players.find((player) => player.id === state.playerId) ?? null;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

function render(): void {
  const snap = state.snapshot;
  const active = document.activeElement;
  const focusId = active instanceof HTMLElement ? active.id : "";
  const selectionStart = active instanceof HTMLInputElement ? active.selectionStart : null;
  const selectionEnd = active instanceof HTMLInputElement ? active.selectionEnd : null;
  const nicknameField = document.querySelector<HTMLInputElement>("#nickname");
  const codeField = document.querySelector<HTMLInputElement>("#code");
  const answerField = document.querySelector<HTMLInputElement>("#answer");
  if (nicknameField) state.nickname = nicknameField.value;
  if (codeField) state.joinCode = codeField.value.toUpperCase();
  const previousAnswer = answerField?.value ?? "";
  app.innerHTML = `
    ${sceneHtml(state.screen === "home")}
    <div class="shell">
      <header class="top">
        <div class="wordmark">${state.screen === "home" ? "" : GAME_NAME}</div>
        <div class="top-actions">
          <button class="icon-btn" id="open-cast" type="button" aria-label="Connect to TV"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 20h8" stroke="currentColor" stroke-width="2"/><path d="M7 14c2-2 8-2 10 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>
          <button class="icon-btn" id="mute" type="button" aria-label="${effectsAreMuted() ? "Effects muted" : "Mute effects"}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h4l5 4V6L8 10H4Z" fill="currentColor"/>${effectsAreMuted() ? `<path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" stroke-width="2"/>` : `<path d="M16 9c2 1.5 2 4.5 0 6" fill="none" stroke="currentColor" stroke-width="2"/>`}</svg></button>
          ${snap && you()?.host ? `<button class="quiet" id="host-controls" type="button">Host controls</button>` : ""}
          ${snap ? `<button class="quiet" id="leave" type="button">Leave</button>` : ""}
        </div>
      </header>
      <main id="main">${state.screen === "home" || state.screen === "create" || state.screen === "join" ? "" : `<p class="sr-only" aria-live="polite" data-status-live>${escapeHtml(currentStatus().announce)}</p>`}${snap?.paused ? `<p class="paused-banner" data-testid="paused-banner">Paused by ${escapeHtml(snap.pausedBy || "the host")}</p>` : ""}${screenHtml()}</main>
      ${hostPanelHtml()}
      <div class="floaters">${state.reactions.map((item) => `<div>${escapeHtml(item)}</div>`).join("")}</div>
      ${state.castOpen ? castPanelHtml({ code: state.snapshot?.code ?? "", device: viewerDevice(), canCast: state.castReady, status: state.castStatus }) : ""}
    </div>
  `;
  document.body.classList.toggle("finale-on", Boolean(state.podium && serverNow() < state.podium.finaleEndsAt));
  document.body.classList.toggle("on-home", state.screen === "home");
  document.body.classList.toggle("in-lobby", snap?.phase === "lobby");
  document.body.classList.toggle("in-round", Boolean(state.round && (snap?.phase === "listen" || snap?.phase === "answer")));
  bind();
  const answer = document.querySelector<HTMLInputElement>("#answer");
  if (answer && (state.pendingSubmit?.text || previousAnswer)) answer.value = state.pendingSubmit?.text || previousAnswer;
  if (focusId) {
    const focused = document.querySelector<HTMLElement>(`#${CSS.escape(focusId)}`);
    focused?.focus();
    if (focused instanceof HTMLInputElement && selectionStart != null && selectionEnd != null) {
      focused.setSelectionRange(selectionStart, selectionEnd);
    }
  }
  if (snap?.phase === "lobby") void drawQr();
  if (state.screen === "home") {
    fitLogo();
    void document.fonts?.ready.then(() => {
      if (state.screen === "home") fitLogo();
    });
  }
  fitDock();
  paintLetters();
  countEarnings();
  document.querySelector<HTMLInputElement>("#answer")?.addEventListener("input", paintLetters);
  paintClock();
}

function screenHtml(): string {
  if (state.screen === "home") return homeHtml();
  if (state.screen === "create") return createHtml();
  if (state.screen === "join") return joinHtml();
  return roomHtml();
}

function phaseEnd(): number | null {
  const snap = state.snapshot;
  if (!snap) return null;
  if (snap.phase === "countdown") return snap.countdownEndsAt ?? snap.phaseEndsAt ?? null;
  if (snap.phase === "listen") return state.round?.answerOpensAt ?? snap.phaseEndsAt ?? null;
  if (snap.phase === "answer") return state.round?.answerClosesAt ?? snap.phaseEndsAt ?? null;
  if (snap.phase === "reveal") return state.reveal?.nextAt ?? state.nextAt ?? snap.phaseEndsAt ?? null;
  if (snap.phase === "leaderboard") return state.nextAt ?? snap.phaseEndsAt ?? null;
  if (snap.phase === "podium") return state.podium?.finaleEndsAt ?? null;
  return snap.phaseEndsAt ?? null;
}

function currentStatus(): StatusModel {
  if (state.screen === "home") {
    return { now: GAME_NAME, next: "Create a room or join with a code.", announce: "Create a room or join with a code.", progress: "", endsAt: null, spanMs: null, count: null };
  }
  if (state.screen === "create") {
    return { now: "Create a game", next: "Open the room when you are ready.", announce: "Open the room when you are ready.", progress: "", endsAt: null, spanMs: null, count: null };
  }
  if (state.screen === "join") {
    return { now: "Join a game", next: "Enter the room code.", announce: "Enter the room code.", progress: "", endsAt: null, spanMs: null, count: null };
  }
  if (state.roomClosed) {
    return { now: "Room closed", next: "This room has ended.", announce: "This room has ended.", progress: "", endsAt: null, spanMs: null, count: null };
  }
  if (state.notice === "Reconnecting…" || (!state.snapshot && state.screen === "room")) {
    return { now: "Reconnecting", next: "Hang on, getting your seat back.", announce: "Reconnecting.", progress: "", endsAt: null, spanMs: null, count: null };
  }
  const snap = state.snapshot;
  if (!snap) {
    return { now: "Finding the room", next: "One moment.", announce: "Finding the room.", progress: "", endsAt: null, spanMs: null, count: null };
  }
  const maths = isMathsSettings(snap.settings) || state.round?.game === "maths" || isKnowledgeSettings(snap.settings) || state.round?.game === "knowledge";
  const ends = phaseEnd();
  const seconds = secondsLeft(ends, serverNow());
  const me = you();
  const roundNo = state.round?.round ?? snap.roundIndex ?? 0;
  const total = state.round?.total ?? snap.roundTotal ?? snap.settings.rounds;
  const progress = roundNo ? `Round ${roundNo} of ${total}` : "";

  if (snap.phase === "lobby") return lobbyStatus(snap, state.playerId);
  if (snap.phase === "countdown") {
    return {
      now: seconds ? String(seconds) : "Go",
      next: maths ? "First question next." : "Listen next.",
      announce: "Starting. Get ready.",
      progress: "",
      endsAt: ends,
      spanMs: 4000,
      count: seconds,
    };
  }
  if (state.round?.waiting) {
    return {
      now: "You're in",
      next: maths ? "You play from the next question." : "You play from the next word.",
      announce: "You play from the next round.",
      progress,
      endsAt: null,
      spanMs: null,
      count: null,
    };
  }
  if (snap.phase === "listen") {
    const who = state.round?.speak ? "Listen" : `Listen to ${state.round?.speakerName ?? "the reader"}`;
    return {
      now: "Listen",
      next: `${who === "Listen" ? "The word is playing." : `${who}.`} Timer starts after the reading.`,
      announce: "Listen. The timer starts after the reading.",
      progress,
      endsAt: ends,
      spanMs: null,
      count: seconds,
    };
  }
  if (snap.phase === "answer") {
    const closed = state.round != null && serverNow() >= state.round.answerClosesAt;
    if (closed) {
      return {
        now: "Time's up",
        next: "Answers next.",
        announce: "Time's up. Answers next.",
        progress,
        endsAt: snap.phaseEndsAt ?? null,
        spanMs: 1200,
        count: null,
      };
    }
    const line = waitingLine(snap, Boolean(me?.submitted), maths);
    return {
      now: me?.submitted ? "Locked in" : maths ? "Type the answer" : "Type the word",
      next: `${line}. ${seconds} seconds left.`,
      announce: me?.submitted ? `Locked in. ${line}.` : maths ? "Type the answer." : "Type the word.",
      progress,
      endsAt: ends,
      spanMs: state.round ? Math.max(1, state.round.answerClosesAt - state.round.answerOpensAt) : null,
      count: seconds,
    };
  }
  if (snap.phase === "reveal") {
    const youAttempt = state.reveal?.you;
    const result = youAttempt?.correct ? `Correct. ${youAttempt.points} points.` : "Wrong. No points.";
    const nextLabel = scoresCountdownLabel(maths || knowledgeNow(), false, seconds).replace("Next word", "Scores").replace("Next question", "Scores");
    return {
      now: state.reveal ? "Marked" : "Marking",
      next: seconds ? `Scores in ${seconds}.` : "Scores next.",
      announce: "Scores next.",
      progress,
      endsAt: ends,
      spanMs: 7000,
      count: seconds,
    };
  }
  if (snap.phase === "leaderboard") {
    const nextRound = (snap.roundIndex ?? roundNo) + 1;
    const label = scoresCountdownLabel(maths || knowledgeNow(), state.upcomingFinal, seconds);
    return {
      now: label,
      next: state.upcomingFinal ? "Last round after this." : "Scores, then the next round.",
      announce: state.upcomingFinal ? "Final round next. Double points." : "Next round soon.",
      progress: `Round ${Math.min(nextRound, total)} of ${total}`,
      endsAt: ends,
      spanMs: 6000,
      count: seconds,
    };
  }
  if (snap.phase === "podium") {
    const finale = state.podium && serverNow() < state.podium.finaleEndsAt;
    if (finale) {
      return { now: "Winner soon", next: "Watch the podium.", announce: "Winner soon.", progress: "", endsAt: ends, spanMs: null, count: null };
    }
    if (me?.host) {
      return { now: "That's the game", next: "Play again when you are ready.", announce: "That's the game. Play again when you are ready.", progress: "", endsAt: null, spanMs: null, count: null };
    }
    const wait = `Waiting for ${hostName(snap)} to start another game.`;
    return { now: "That's the game", next: wait, announce: wait, progress: "", endsAt: null, spanMs: null, count: null };
  }
  return { now: GAME_NAME, next: "", announce: GAME_NAME, progress: "", endsAt: null, spanMs: null, count: null };
}

async function openCastPanel(): Promise<void> {
  state.castOpen = true;
  state.castStatus = "";
  state.castReady = castSupportedHere() ? await displayAvailable(state.snapshot?.code ?? "") : false;
  render();
}

async function beginCast(): Promise<void> {
  const code = state.snapshot?.code ?? "";
  if (!code) {
    state.castStatus = "Create a room first.";
    render();
    return;
  }
  const result = await startCast(code);
  if (!result.ok) {
    state.castStatus = result.reason === "cancelled" ? "Cast cancelled." : "No TV found.";
    render();
    return;
  }
  state.castStatus = "Connected";
  result.connection.addEventListener("close", () => {
    state.castStatus = "Disconnected";
    render();
  });
  result.connection.addEventListener("terminate", () => {
    state.castStatus = "Disconnected";
    render();
  });
  render();
}

async function resumeCast(): Promise<void> {
  const connection = await reconnectCast(state.snapshot?.code ?? "");
  state.castStatus = connection ? "Connected" : "Could not reconnect.";
  render();
}

function paintClock(): void {
  const model = currentStatus();
  paintStatusClock(serverNow(), model.endsAt, model.spanMs, (seconds) => {
    if (state.snapshot?.phase === "leaderboard") {
      return scoresCountdownLabel(mathsNow() || knowledgeNow(), state.upcomingFinal, seconds);
    }
    return String(seconds);
  });
  const live = document.querySelector("[data-status-live]");
  if (live && model.announce !== state.lastAnnounce) {
    state.lastAnnounce = model.announce;
    live.textContent = model.announce;
  }
}

function homeHtml(): string {
  return `
    <section class="home">
      <div class="home-hero">
        ${logoSvg()}
        <div class="home-bee">${beeSvg({ id: "mascot", mood: "idle", size: 168, title: `${GAME_NAME} bee`, mascot: true })}</div>
        ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ""}
      </div>
      <div class="home-actions">
        <button class="choice" id="go-create" type="button" aria-label="Create a game">Create</button>
        <button class="choice alt" id="go-join" type="button" aria-label="Join with a code">Join</button>
      </div>
    </section>
  `;
}

function categoryTiles(): string {
  return `
    <p class="kicker">Category</p>
    <div class="tiles" id="category-tiles">
      ${CATEGORIES.map((item) => `<button class="tile" type="button" data-category="${item.id}" aria-pressed="${state.category === item.id}"><span class="tile-mark" aria-hidden="true"></span>${escapeHtml(item.label)}</button>`).join("")}
    </div>
  `;
}

function createHtml(): string {
  return `
    <h2>Create a game</h2>
    <label class="field"><span>Your nickname</span><input id="nickname" type="text" maxlength="16" value="${escapeHtml(state.nickname)}" autocomplete="nickname" /></label>
    <div class="stack create-go">
      <button class="primary" id="create" type="button" ${state.connecting ? "disabled" : ""}>${state.connecting ? "Connecting…" : "Open the room"}</button>
      ${state.pendingAction && !state.connecting ? `<button class="secondary" id="retry-connect" type="button">Try again</button>` : ""}
    </div>
    ${gamePickerHtml(state.game)}
    <p class="kicker">Level</p>
    <div class="steps" id="difficulty">
      ${DIFFICULTIES.map((item) => `<button class="step secondary" type="button" data-difficulty="${item.id}" aria-pressed="${state.difficulty === item.id}">${item.label}<small>${escapeHtml(mathsCreateHint(state.game, item.id))}</small></button>`).join("")}
    </div>
    ${state.game === "maths" ? mathsTopicHtml(state.topic) : state.game === "knowledge" ? knowledgeSubjectHtml(state.subject, state.knowledgeSubjects) : categoryTiles()}
    <p class="kicker">Rounds</p>
    <div class="chips" id="rounds">
      ${[3, 5, 8, 10, 12].map((count) => `<button class="chip" type="button" data-rounds="${count}" aria-pressed="${state.rounds === count}">${count}</button>`).join("")}
    </div>
    ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ""}
    <div class="stack">
      <button class="quiet" id="back" type="button">Back</button>
    </div>
  `;
}

function joinHtml(): string {
  return `
    <h2>Join a game</h2>
    <label class="field"><span>Room code</span><input id="code" type="text" maxlength="6" value="${escapeHtml(state.joinCode)}" autocapitalize="characters" autocomplete="off" spellcheck="false" /></label>
    <label class="field"><span>Your nickname</span><input id="nickname" type="text" maxlength="16" value="${escapeHtml(state.nickname)}" autocomplete="nickname" /></label>
    ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ""}
    <div class="stack">
      <button class="primary" id="join" type="button" ${state.connecting ? "disabled" : ""}>${state.connecting ? "Connecting…" : "Join"}</button>
      ${state.pendingAction && !state.connecting ? `<button class="secondary" id="retry-connect" type="button">Try again</button>` : ""}
      <button class="quiet" id="back" type="button">Back</button>
    </div>
  `;
}

function hostPanelHtml(): string {
  const snap = state.snapshot;
  if (!state.hostPanel || !snap || !you()?.host) return "";
  const others = snap.players.filter((player) => player.id !== snap.hostId);
  const confirmRemove = state.hostConfirm && state.hostConfirm !== "restart" && state.hostConfirm !== "end"
    ? snap.players.find((player) => player.id === state.hostConfirm)
    : undefined;
  return `
    <div class="host-panel" data-testid="host-panel" role="dialog" aria-label="Host controls">
      <h2>Host controls</h2>
      <p class="note">Pause the game, remove a player, restart into the lobby, or end the game for everyone.</p>
      ${snap.phase === "lobby" ? "" : `<button class="primary" id="host-pause" type="button">${snap.paused ? "Resume" : "Pause"}</button>`}
      ${state.hostConfirm === "restart" ? `
        <p>Restart keeps this room. Scores go back to zero and everyone returns to the lobby.</p>
        <button class="primary" id="host-restart-yes" type="button">Yes, restart into the lobby</button>
      ` : `<button class="secondary" id="host-restart" type="button">Restart into the lobby</button>`}
      ${state.hostConfirm === "end" ? `
        <p>End the game for everyone? The room closes and this code stops working.</p>
        <button class="primary" id="host-end-yes" type="button">Yes, end the game</button>
      ` : `<button class="secondary" id="host-end" type="button">End game for everyone</button>`}
      ${confirmRemove ? `
        <p>Remove ${escapeHtml(confirmRemove.nickname)}?</p>
        <button class="primary" id="host-remove-yes" type="button">Yes, remove</button>
      ` : `
        <p class="kicker">Remove a player</p>
        ${others.length ? others.map((player) => `<button class="secondary" type="button" data-remove="${escapeHtml(player.id)}">${escapeHtml(player.nickname)}</button>`).join("") : `<p class="note">Nobody else is in the room.</p>`}
      `}
      <button class="quiet" id="host-close" type="button">Close</button>
    </div>
  `;
}

function roomHtml(): string {
  if (state.roomClosed) {
    return `<h2>Room closed</h2><p class="lede">${escapeHtml(state.roomClosed)}</p><button class="primary" id="back-home" type="button">Back home</button>`;
  }
  const snap = state.snapshot;
  if (!snap) return `<p class="lede">Finding the room…</p>`;
  if (snap.phase === "countdown") return countdownHtml();
  if (state.podium || snap.phase === "podium") return podiumHtml();
  if (state.board || snap.phase === "leaderboard") return boardHtml();
  if (state.reveal || snap.phase === "reveal") return revealHtml();
  if (state.round && (snap.phase === "listen" || snap.phase === "answer")) return roundHtml();
  return lobbyHtml();
}

function countdownHtml(): string {
  const snap = state.snapshot!;
  const ends = snap.countdownEndsAt ?? snap.phaseEndsAt ?? serverNow();
  const left = secondsLeft(ends, serverNow());
  return `
    <div class="count-stage">
      ${beeSvg({ id: "mascot", mood: "listening", size: 96, title: "Get ready" })}
      <p class="kicker">Starting</p>
      <div class="big-count" data-count data-testid="countdown">${left || "Go"}</div>
      <p class="lede">${isMathsSettings(snap.settings) || isKnowledgeSettings(snap.settings) ? "First question next." : "Listen next."}</p>
      ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ""}
      ${doubleItCardHtml(snap, state.playerId)}
    </div>
  `;
}

function lobbyHtml(): string {
  const snap = state.snapshot!;
  const link = `${location.origin}/j/${snap.code}`;
  const me = you();
  return `
    <div class="lobby">
      <section class="lobby-code sign">
        <div class="code-tiles" data-testid="room-code" aria-label="${escapeHtml(snap.code)}">${escapeHtml(snap.code)}</div>
        <p class="lede join-link">${escapeHtml(link)}</p>
        <div class="lobby-share">
          <button type="button" id="share">Share</button>
          <button type="button" id="copy">Copy link</button>
        </div>
        <div class="lobby-tv">
          ${me?.host ? `<a class="tv-launch" id="open-tv" href="/tv/${escapeHtml(snap.code)}" target="_blank" rel="noreferrer"><strong>Open TV screen</strong><span>Show the TV page on this device</span></a>` : ""}
          <button type="button" id="lobby-cast"><strong>Connect to TV</strong><span>Find a TV on this Wi-Fi</span></button>
        </div>
        <canvas class="qr" id="qr" width="148" height="148" aria-label="QR code for the join link"></canvas>
      </section>
      <section>
        <ul class="players lobby-people">
          ${snap.players.map((player) => {
            const team = snap.settings.teamMode ? teamOf(snap, player.id) : undefined;
            return `
            <li class="cell ${player.ready ? "is-ready" : ""}">
              ${avatarHtml(player.id, player.ready ? "cheering" : "idle", 56)}
              <span class="who-chip">${escapeHtml(player.nickname)}</span>
              <span class="meta">${team ? `${escapeHtml(team.name)} · ` : ""}${player.host ? "Host · " : ""}${player.id === state.playerId ? "You · " : ""}${player.connected ? (player.ready ? "Ready" : "Not ready") : "Away"}</span>
              <span class="tick" aria-hidden="true">${player.ready ? "✓" : ""}</span>
            </li>`;
          }).join("")}
        </ul>
        ${teamLobbyHtml(snap, Boolean(me?.host), me?.teamId ?? null)}
        ${doubleItCardHtml(snap, state.playerId)}
        <div class="wait-card">${beeSvg({ id: "mascot", mood: "idle", size: 56, title: "Waiting" })}<span>${snap.players.filter((player) => player.ready).length} ready</span></div>
        ${state.notice ? `<p class="notice">${escapeHtml(state.notice)}</p>` : ""}
        ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ""}
        ${reactionBar()}
      </section>
      <p class="note">${escapeHtml(labelFor(snap))}</p>
      ${isMathsSettings(snap.settings) || isKnowledgeSettings(snap.settings) ? "" : `<p class="note">British spelling is used. American spellings count too.</p>`}
      <details class="lobby-tools" ${me?.host ? "open" : ""}>
        <summary>Room settings</summary>
        <div class="row-actions">
          <button type="button" id="test-sound">Test sound</button>
        </div>
        ${state.playing ? `<p class="listen-state" data-testid="playing">Playing...</p>` : ""}
        ${state.hearFailed ? `<p class="error">Turn up the volume and turn off silent mode, or open the link in Safari or Chrome.</p>` : ""}
        ${isMathsSettings(snap.settings) || isKnowledgeSettings(snap.settings) ? "" : speakerNote(snap)}
        ${me?.host ? gameSwitchHtml(snap) : ""}
        ${me?.host && !isMathsSettings(snap.settings) && !isKnowledgeSettings(snap.settings) ? speakerControls(snap) : ""}
        ${forfeitLobbyHtml(snap, Boolean(me?.host))}
      </details>
    </div>
    <div class="dock lobby-dock">
      <button class="primary" id="ready" type="button">${me?.ready ? "Ready" : "Tap when you are ready"}</button>
      ${me?.host ? `<button class="secondary" id="start" type="button">Start without waiting</button>` : ""}
    </div>
  `;
}

function speakerName(snap: LobbySnapshot): string {
  if (snap.settings.speakerId === "tv") return "the TV";
  const speaker = snap.players.find((player) => player.id === snap.settings.speakerId);
  return speaker?.nickname ?? "the host";
}

function speakerNote(snap: LobbySnapshot): string {
  if (snap.settings.speakerMode !== "one") return "";
  return `<p class="note">One device reads the word: ${escapeHtml(speakerName(snap))}.</p>`;
}

function speakerControls(snap: LobbySnapshot): string {
  return `
    <details class="options" ${state.optionsOpen ? "open" : ""}>
      <summary>Room options</summary>
      <div class="segment" id="speaker-mode">
        <button type="button" data-speaker="everyone" aria-pressed="${snap.settings.speakerMode !== "one"}">Everyone's phone</button>
        <button type="button" data-speaker="one" aria-pressed="${snap.settings.speakerMode === "one"}">One device</button>
      </div>
      ${snap.settings.speakerMode === "one" ? `
        <label class="field"><span>Who reads the word</span>
          <select id="speaker-pick">${snap.players.map((player) => `<option value="${escapeHtml(player.id)}" ${player.id === snap.settings.speakerId ? "selected" : ""}>${escapeHtml(player.nickname)}</option>`).join("")}<option value="tv" ${snap.settings.speakerId === "tv" ? "selected" : ""}>TV screen</option></select>
        </label>` : ""}
    </details>
  `;
}

function reactionBar(): string {
  return `<div class="reactions">${REACTIONS.map((emoji) => `<button type="button" data-react="${emoji}" aria-label="React ${emoji}">${emoji}</button>`).join("")}</div>`;
}

function labelFor(snap: LobbySnapshot): string {
  if (isMathsSettings(snap.settings)) return mathsLobbyNote(snap);
  if (isKnowledgeSettings(snap.settings)) return knowledgeLobbyNote(snap);
  const category = CATEGORIES.find((item) => item.id === snap.settings.category)?.label ?? snap.settings.category;
  return `${snap.settings.difficulty} · ${category} · ${snap.settings.rounds} rounds`;
}

function gameSwitchHtml(snap: LobbySnapshot): string {
  return `<div class="game-switch">${gamePickerHtml(snap.settings.game ?? "spelling", "game-lobby")}${isMathsSettings(snap.settings) ? mathsTopicHtml(snap.settings.topic ?? "mix") : ""}${isKnowledgeSettings(snap.settings) ? knowledgeSubjectHtml(state.subject, state.knowledgeSubjects) : ""}</div>`;
}

function mathsNow(): boolean {
  return isMathsSettings(state.snapshot?.settings) || state.round?.game === "maths" || state.reveal?.game === "maths" || state.podium?.game === "maths";
}

function knowledgeNow(): boolean {
  return isKnowledgeSettings(state.snapshot?.settings) || state.round?.game === "knowledge" || state.reveal?.game === "knowledge" || state.podium?.game === "knowledge";
}

function roundHtml(): string {
  const round = state.round!;
  const snap = state.snapshot!;
  const me = you();
  const open = snap.phase === "answer";
  if (round.game === "knowledge" || isKnowledgeSettings(snap.settings)) {
    return knowledgeRoundHtml({
      round: round.round,
      total: round.total,
      final: round.final,
      prompt: round.prompt ?? "",
      waiting: round.waiting,
      open,
      submitted: Boolean(me?.submitted),
      sending: Boolean(state.pendingSubmit) && !me?.submitted,
      submittedNames: state.submittedNames,
      notice: state.notice,
      error: state.error,
      hintHtml: hintHtml({ available: Boolean(round.hintAvailable) && !me?.hintUsed && !me?.submitted, hint: state.hint, waiting: round.waiting }),
      banner: doubleItRoundBanner(me ?? null),
    });
  }
  if (round.game === "maths" || isMathsSettings(snap.settings)) {
    const left = Math.max(0, round.answerClosesAt - serverNow());
    const total = Math.max(1, round.answerClosesAt - round.answerOpensAt);
    const width = open ? Math.max(0, Math.min(100, (left / total) * 100)) : 100;
    return mathsRoundHtml({
      round: round.round,
      total: round.total,
      final: round.final,
      nickname: me?.nickname ?? "",
      topic: round.categoryLabel,
      prompt: round.prompt ?? "",
      waiting: round.waiting,
      open,
      submitted: Boolean(me?.submitted),
      sending: Boolean(state.pendingSubmit) && !me?.submitted,
      width,
      submittedNames: state.submittedNames,
      notice: state.notice,
      error: state.error,
      banner: doubleItRoundBanner(me ?? null),
    });
  }
  const left = Math.max(0, round.answerClosesAt - serverNow());
  const total = Math.max(1, round.answerClosesAt - round.answerOpensAt);
  const width = open ? Math.max(0, Math.min(100, (left / total) * 100)) : 100;
  const seconds = Math.ceil(left / 1000);
  return `
    <div class="round-bar">
      <div class="pips" aria-label="Round ${round.round} of ${round.total}">${Array.from({ length: round.total }, (_, index) => `<i class="${index < round.round ? "on" : ""}"></i>`).join("")}</div>
      <div class="timer-ring ${open && seconds <= 5 ? "is-late" : ""}" data-seconds data-testid="seconds-left">${open ? seconds : "–"}</div>
      <span class="sr-only">${escapeHtml(me?.nickname ?? "")}</span>
    </div>
    <div class="listen-stage round-stage">
      ${round.final ? `<p class="note" data-testid="double-points">Last word. Double points.</p>` : ""}
      ${doubleItRoundBanner(me ?? null)}
      ${round.waiting ? `<p class="lede">You joined during a round. You can play from the next one.</p>` : ""}
      <p class="round-cue">${round.waiting ? "Next word soon" : open ? (me?.submitted ? "Locked in" : state.pendingSubmit ? "Sending…" : "Type the word") : "Listen"}</p>
      ${round.speak ? `<button class="speaker ${state.playing ? "is-playing" : ""}" type="button" data-hear="word" aria-label="Replay word"><svg viewBox="0 0 48 48" aria-hidden="true"><path d="M8 18h8l10-8v28L16 30H8Z" fill="#1a1408"/><path d="M32 16c6 4 6 12 0 16" fill="none" stroke="#1a1408" stroke-width="3" stroke-linecap="round"/></svg></button>` : `<p class="listen-state" data-testid="listen-state">Listen to ${escapeHtml(round.speakerName ?? "the reader")}.</p>`}
      ${state.playing && round.speak ? `<p class="listen-state sr-only" data-testid="playing">Playing...</p>` : ""}
      ${state.hearFailed && round.speak ? `<button class="tap-hear" id="tap-hear" type="button">Tap to hear the word</button>` : ""}
      ${state.hearFailed && round.speak ? `<p class="error">Turn up the volume and turn off silent mode, or open the link in Safari or Chrome.</p>` : ""}
      ${open ? `<div class="tiles-letters" data-letters aria-hidden="true"></div>` : ""}
      <div class="tool-row hear-row">
        ${round.speak ? `<button type="button" data-hear="slow">Slower</button><button type="button" data-hear="sentence">Replay sentence</button>` : ""}
        ${hintHtml({ available: !me?.hintUsed && !me?.submitted, hint: state.hint, waiting: round.waiting })}
      </div>
      <div class="answer-bees">${snap.players.filter((player) => !player.waiting).map((player) => `<span class="pip ${player.submitted ? "in" : ""}" title="${escapeHtml(player.nickname)}" aria-label="${escapeHtml(player.nickname)}${player.submitted ? ", answered" : ", still answering"}">${avatarHtml(player.id, player.submitted ? "cheering" : "listening", 36)}</span>`).join("")}</div>
      <p class="submitted">${state.submittedNames.length ? `In: ${state.submittedNames.map(escapeHtml).join(", ")}` : "Nobody has sent a spelling yet."}</p>
      ${state.notice ? `<p class="notice">${escapeHtml(state.notice)}</p>` : ""}
      ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ""}
    </div>
    ${round.waiting ? "" : `
      <div class="dock">
        <form id="answer-form">
          <label class="field" style="margin:0">
            <span>Your spelling</span>
            <input id="answer" type="text" name="spelling" maxlength="40" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" ${me?.submitted || !open ? "disabled" : ""} />
          </label>
          <button type="submit" ${me?.submitted || state.pendingSubmit || !open ? "disabled" : ""}>${me?.submitted ? "Sent" : state.pendingSubmit ? "Sending…" : "Submit"}</button>
        </form>
      </div>`}
  `;
}

function revealHtml(): string {
  const reveal = state.reveal;
  if (reveal && reveal.game === "knowledge") {
    return knowledgeRevealHtml({
      prompt: reveal.prompt ?? "",
      answer: reveal.knowledgeAnswer ?? "",
      fact: reveal.fact ?? "",
      fastest: reveal.fastest ?? [],
      you: reveal.you,
      attempts: reveal.attempts,
      reactions: reactionBar(),
      extra: doubleItRevealHtml(reveal.attempts),
    });
  }
  if (reveal && (reveal.game === "maths" || reveal.answer != null)) {
    return mathsRevealHtml({
      prompt: reveal.prompt ?? "",
      answer: reveal.answer ?? 0,
      working: reveal.working ?? "",
      fastest: reveal.fastest ?? [],
      you: reveal.you,
      attempts: reveal.attempts,
      reactions: reactionBar(),
      extra: doubleItRevealHtml(reveal.attempts),
    });
  }
  if (!reveal) return `<p class="lede">${mathsNow() || knowledgeNow() ? "Marking the answers…" : "Marking the spellings…"}</p>`;
  const youAttempt = reveal.you;
  const marks = youAttempt ? markAttempt(youAttempt.attempt || "", reveal.word, reveal.accepted) : [];
  return `
    <section class="reveal-stage">
      <div class="reveal-word" data-testid="reveal-word">${[...reveal.word].map((letter, index) => `<span style="animation-delay:${index * 70}ms">${escapeHtml(letter)}</span>`).join("")}</div>
      ${reveal.accepted.length ? `<p class="also-line" data-testid="also-spelling">${escapeHtml(spellingLine(reveal.word, reveal.accepted))}</p>` : ""}
      <p class="lede reveal-sentence">${escapeHtml(reveal.sentence)}</p>
      <p class="stamp ${youAttempt?.correct ? "" : "bad"}">${youAttempt?.correct ? "Correct!" : "So close!"}</p>
      <p class="earn ${youAttempt?.correct ? "is-right" : "is-wrong"}"><b data-earn="${youAttempt?.points ?? 0}">0</b><span>points</span></p>
      <p class="result-line ${youAttempt?.correct ? "is-right" : "is-wrong"}">${youAttempt?.correct ? "Correct." : "Wrong. No points."}</p>
      <div class="attempt" aria-label="Your spelling">${youAttempt?.attempt ? marks.map((mark) => `<span class="${mark.mark}">${escapeHtml(mark.char)}</span>`).join("") : "No answer"}</div>
      <ul class="score-chips">
        ${reveal.attempts.map((attempt) => `<li>${avatarHtml(attempt.playerId, attempt.correct ? "cheering" : "wincing", 56)}<span>${escapeHtml(attempt.nickname)}</span><strong>${attempt.correct ? `+${attempt.points}` : "0"}</strong></li>`).join("")}
      </ul>
      ${doubleItRevealHtml(reveal.attempts)}
      ${reactionBar()}
    </section>
  `;
}

function boardHtml(): string {
  const rows = state.board ?? [];
  return `
    <h2>Scores</h2>
    <p data-testid="round-progress">Round ${Math.min((state.snapshot?.roundIndex ?? 0) + 1, state.snapshot?.roundTotal ?? 0)} of ${state.snapshot?.roundTotal ?? ""}</p>
    ${teamStandingsHtml(state.teams)}
    ${state.upcomingFinal ? `<p class="note" data-testid="double-soon">${mathsNow() || knowledgeNow() ? "Next question is the last one. Double points." : "Next word is the last one. Double points."}</p>` : ""}
    <p class="score-count-label" data-count-label data-testid="scores-countdown">${escapeHtml(scoresCountdownLabel(mathsNow() || knowledgeNow(), state.upcomingFinal, secondsLeft(phaseEnd(), serverNow())))}</p>
    <ol class="board race">
      ${rows.map((row) => {
        const top = rows[0]?.score ?? 0;
        const width = top > 0 ? Math.round((row.score / top) * 100) : 0;
        const move = row.rank < row.previousRank ? "up" : row.rank > row.previousRank ? "down" : "";
        const leader = top > 0 && row.rank === 1;
        return `<li class="${leader ? "is-leader" : ""}">
          <span class="rank">${row.rank}</span>
          ${avatarHtml(row.playerId, leader ? "crowned" : "idle", 56)}
          <div>
            <div class="who">${escapeHtml(row.nickname)}${move ? `<span class="move ${move}">${move === "up" ? "Up" : "Down"}</span>` : ""}</div>
            <div class="lane"><b style="transform:scaleX(${width / 100})"></b></div>
          </div>
          <span class="pts">${row.score}</span>
        </li>`;
      }).join("")}
    </ol>
    ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ""}
    ${doubleItCardHtml(state.snapshot, state.playerId)}
    ${reactionBar()}
  `;
}

function winnersOf(rows: LeaderboardRow[]): LeaderboardRow[] {
  const top = rows[0]?.score;
  if (top == null) return [];
  return rows.filter((row) => row.score === top);
}

function winnerLabel(rows: LeaderboardRow[], teams: TeamStanding[] = []): string {
  if (teams.length) return teamHeadline(teams);
  return resultHeadline(rows);
}

function noWinner(rows: LeaderboardRow[], teams: TeamStanding[] = []): boolean {
  if (teams.length) return teams.every((team) => team.score === 0);
  return rows.length === 0 || rows.every((row) => row.score === 0);
}

function rowsAt(rows: LeaderboardRow[], rank: number): LeaderboardRow[] {
  return rows.filter((row) => row.rank === rank);
}

const FINALE_STEPS = [0.18, 0.4, 0.45, 0.58, 0.74];

function finaleHtml(podium: NonNullable<typeof state.podium>): string {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const elapsed = Math.max(0, serverNow() - podium.finaleStartsAt);
  const span = Math.max(1, podium.finaleEndsAt - podium.finaleStartsAt);
  const step = reduced ? 1 : elapsed / span;
  const rows = podium.rows;
  const teams = podium.teams ?? [];
  const me = you();
  const blank = noWinner(rows, teams);
  const winners = winnersOf(rows);
  const tiedTeams = teams.filter((team) => team.score === teams[0]?.score).length > 1;
  const showThird = !blank && rowsAt(rows, 3).length > 0 && step >= 0.18;
  const showSecond = !blank && rowsAt(rows, 2).length > 0 && step >= 0.4;
  const showFirst = blank ? step >= 0.45 : step >= 0.74;
  const cue = blank
    ? (showFirst ? "Nobody cracked it this time." : "Drumroll")
    : showFirst ? ((teams.length ? tiedTeams : winners.length > 1) ? "Joint winners" : "Winner")
    : step >= 0.58 ? "And the winner"
    : showSecond ? "Second"
    : showThird ? "Third"
    : "Drumroll";
  return `
    <div class="finale" data-testid="finale">
      <div class="spotlight" aria-hidden="true"></div>
      <div class="finale-bee">${beeSvg({ id: "mascot", mood: showFirst && !blank ? "crowned" : "cheering", size: 120, title: GAME_NAME, mascot: true })}</div>
      <p class="finale-cue">${cue}</p>
      ${blank ? "" : `
      <div class="podium finale-podium">
        ${showSecond ? finaleGroup(rowsAt(rows, 2), "Second") : `<div class="place"></div>`}
        ${showFirst ? finaleGroup(rowsAt(rows, 1), "First", true) : `<div class="place first"><div class="note">First</div><div class="who">…</div></div>`}
        ${showThird ? finaleGroup(rowsAt(rows, 3), "Third") : `<div class="place"></div>`}
      </div>`}
      ${showFirst && !blank ? `<h1 class="winner-name">${escapeHtml(winnerLabel(rows, teams))}</h1>` : ""}
      ${showFirst && !blank && !reduced ? `<div class="confetti" aria-hidden="true">${Array.from({ length: 18 }, (_, i) => `<i style="left:${(i * 17) % 100}%;animation-delay:${(i % 6) * 80}ms;background:${["#ffc53d", "#e23d4a", "#3ddea8", "#fff8ee"][i % 4]}"></i>`).join("")}</div>` : ""}
      ${me?.host ? `<button class="quiet" id="skip-finale" type="button">Skip</button>` : ""}
    </div>
  `;
}

function finaleGroup(rows: LeaderboardRow[], label: string, first = false): string {
  if (!rows.length) return `<div class="place"><div class="note">${label}</div></div>`;
  return `<div class="place ${first ? "first" : ""}"><div class="note">${label}</div>${rows.map((row) => `<div class="place-person">${avatarHtml(row.playerId, first ? "crowned" : "cheering", first ? 88 : 64)}<div class="who">${escapeHtml(row.nickname)}</div><div class="pts">${row.score}</div></div>`).join("")}</div>`;
}

function podiumHtml(): string {
  const podium = state.podium;
  const snap = state.snapshot;
  if (!podium) return `<p class="lede">Counting the scores…</p>`;
  if (serverNow() < podium.finaleEndsAt) return finaleHtml(podium);
  const me = you();
  const blank = noWinner(podium.rows, podium.teams ?? []);
  return `
    <p class="note">The night is over</p>
    <h1 class="results-title">${escapeHtml(winnerLabel(podium.rows, podium.teams ?? []))}</h1>
    ${teamStandingsHtml(podium.teams)}
    ${blank ? `<ul class="score-chips">${podium.rows.map((row) => `<li>${avatarHtml(row.playerId, "idle", 56)}<span>${escapeHtml(row.nickname)}</span><strong>${row.score}</strong></li>`).join("")}</ul>` : `<div class="podium">
      ${placeGroup(rowsAt(podium.rows, 2), "Second")}
      ${placeGroup(rowsAt(podium.rows, 1), "First", true)}
      ${placeGroup(rowsAt(podium.rows, 3), "Third")}
    </div>`}
    <section class="awards">
      <h2>Awards</h2>
      ${podium.awards.filter((award) => award.detail.trim() && award.nickname.trim()).length ? podium.awards.filter((award) => award.detail.trim() && award.nickname.trim()).map((award) => `<article data-testid="award"><strong>${escapeHtml(award.title)}</strong><div>${escapeHtml(award.nickname)} · ${escapeHtml(award.detail)}</div></article>`).join("") : `<p class="note">No extra awards this time.</p>`}
    </section>
    ${forfeitCardHtml(podium.forfeit, state.playerId, Boolean(me?.host))}
    ${podium.game === "knowledge" ? knowledgePodiumRecap(podium.knowledge ?? []) : podium.game === "maths" ? mathsPodiumRecap(podium.questions ?? []) : `<section class="recap">
      <h2>The words</h2>
      <ul class="players recap-words">${podium.words.map((item) => `<li><strong>${escapeHtml(spellingLine(item.word, item.accepted ?? []))}</strong><span class="meta">${escapeHtml(item.sentence)}</span></li>`).join("")}</ul>
    </section>`}
    ${reactionBar()}
    ${me?.host ? `
      <div class="stack">
        <button class="primary" id="again" type="button">Play again</button>
      </div>
      ${isKnowledgeSettings(snap?.settings) ? `${gamePickerHtml("knowledge", "game-again")}${knowledgeSubjectHtml(state.subject, state.knowledgeSubjects)}` : isMathsSettings(snap?.settings) ? mathsPlayAgainHtml(snap, snap?.settings.difficulty ?? state.difficulty, snap?.settings.topic ?? state.topic) : `
      <label class="field"><span>Difficulty</span></label>
      <div class="segment" id="difficulty">
        ${DIFFICULTIES.map((item) => `<button type="button" data-difficulty="${item.id}" aria-pressed="${snap?.settings.difficulty === item.id}">${item.label}</button>`).join("")}
      </div>
      <label class="field"><span>Category</span>
        <select id="category">${CATEGORIES.map((item) => `<option value="${item.id}" ${snap?.settings.category === item.id ? "selected" : ""}>${item.label}</option>`).join("")}</select>
      </label>
      ${gamePickerHtml(snap?.settings.game ?? "spelling", "game-again")}`}
    ` : `<p class="note" data-testid="waiting-host">Waiting for ${escapeHtml(hostName(snap!))} to start another game.</p>`}
  `;
}

function placeGroup(rows: LeaderboardRow[], label: string, first = false): string {
  if (!rows.length) return `<div class="place"><div class="note">${label}</div><div class="who">—</div></div>`;
  return `<div class="place ${first ? "first" : ""}"><div class="note">${label}</div>${rows.map((row) => `<div class="place-person">${avatarHtml(row.playerId, first ? "crowned" : "cheering", first ? 88 : 64)}<div class="who">${escapeHtml(row.nickname)}</div><div class="pts">${row.score} points</div></div>`).join("")}</div>`;
}

async function drawQr(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>("#qr");
  if (!canvas || !state.code) return;
  await QRCode.toCanvas(canvas, `${location.origin}/j/${state.code}`, { width: 148, margin: 1, color: { dark: "#1c1915", light: "#fffdf7" } });
}

function bind(): void {
  document.querySelector("#mute")?.addEventListener("click", () => {
    setEffectsMuted(!effectsAreMuted());
    render();
  });
  document.querySelector("#host-controls")?.addEventListener("click", () => {
    state.hostPanel = true;
    state.hostConfirm = "";
    render();
  });
  document.querySelector("#host-close")?.addEventListener("click", () => {
    state.hostPanel = false;
    state.hostConfirm = "";
    render();
  });
  document.querySelector("#host-pause")?.addEventListener("click", () => {
    send({ type: state.snapshot?.paused ? "resume" : "pause" });
  });
  document.querySelector("#host-restart")?.addEventListener("click", () => {
    state.hostConfirm = "restart";
    render();
  });
  document.querySelector("#host-end")?.addEventListener("click", () => {
    state.hostConfirm = "end";
    render();
  });
  document.querySelector("#host-end-yes")?.addEventListener("click", () => {
    state.hostPanel = false;
    state.hostConfirm = "";
    send({ type: "endGame" });
  });
  document.querySelector("#host-restart-yes")?.addEventListener("click", () => {
    state.hostPanel = false;
    state.hostConfirm = "";
    state.pendingSubmit = null;
    send({ type: "restartGame" });
  });
  document.querySelectorAll<HTMLButtonElement>("[data-remove]").forEach((button) => {
    button.addEventListener("click", () => {
      state.hostConfirm = button.dataset.remove ?? "";
      render();
    });
  });
  document.querySelector("#host-remove-yes")?.addEventListener("click", () => {
    const playerId = state.hostConfirm;
    state.hostConfirm = "";
    if (playerId && playerId !== "restart" && playerId !== "end") send({ type: "removePlayer", playerId });
    render();
  });
  document.querySelector("#leave")?.addEventListener("click", () => {
    state.leaving = true;
    send({ type: "leave" });
    clearSeat();
    state.snapshot = null;
    state.screen = "home";
    state.roomClosed = "";
    state.round = null;
    state.reveal = null;
    state.board = null;
    state.podium = null;
    history.replaceState(null, "", "/");
    render();
  });
  document.querySelector("#go-create")?.addEventListener("click", () => {
    void unlockAudio();
    state.screen = "create";
    state.error = "";
    render();
  });
  document.querySelector("#go-join")?.addEventListener("click", () => {
    void unlockAudio();
    state.screen = "join";
    state.error = "";
    render();
  });
  document.querySelector("#open-cast")?.addEventListener("click", () => { void openCastPanel(); });
  document.querySelector("#lobby-cast")?.addEventListener("click", () => { void openCastPanel(); });
  document.querySelector("#cast-close")?.addEventListener("click", () => {
    state.castOpen = false;
    render();
  });
  document.querySelector("#cast-start")?.addEventListener("click", () => { void beginCast(); });
  document.querySelector("#cast-reconnect")?.addEventListener("click", () => { void resumeCast(); });
  document.querySelector("#back-home")?.addEventListener("click", () => {
    state.roomClosed = "";
    state.screen = "home";
    render();
  });
  document.querySelector("#back")?.addEventListener("click", () => {
    state.screen = "home";
    state.error = "";
    render();
  });
  document.querySelector("#nickname")?.addEventListener("input", (event) => {
    state.nickname = (event.target as HTMLInputElement).value;
  });
  document.querySelector("#code")?.addEventListener("input", (event) => {
    state.joinCode = (event.target as HTMLInputElement).value.toUpperCase();
  });
  document.querySelector("#category")?.addEventListener("change", (event) => {
    state.category = (event.target as HTMLSelectElement).value as CategoryId;
    if (state.snapshot?.players.find((player) => player.id === state.playerId)?.host) {
      sendSettings();
    }
  });
  document.querySelectorAll<HTMLButtonElement>("[data-subject]").forEach((button) => {
    button.addEventListener("click", () => {
      state.subject = (button.dataset.subject as KnowledgePick) || "mix";
      if (state.snapshot?.players.find((player) => player.id === state.playerId)?.host) sendSettings();
      else render();
    });
  });
  document.querySelectorAll<HTMLButtonElement>("[data-category]").forEach((button) => {
    button.addEventListener("click", () => {
      state.category = button.dataset.category as CategoryId;
      render();
    });
  });
  document.querySelector("#topic")?.addEventListener("change", (event) => {
    state.topic = (event.target as HTMLSelectElement).value as MathsTopic;
    if (state.snapshot?.players.find((player) => player.id === state.playerId)?.host) sendSettings();
  });
  document.querySelectorAll<HTMLButtonElement>("[data-game]").forEach((button) => {
    button.addEventListener("click", () => {
      state.game = button.dataset.game === "maths" ? "maths" : button.dataset.game === "knowledge" ? "knowledge" : "spelling";
      if (state.snapshot?.players.find((player) => player.id === state.playerId)?.host) sendSettings();
      else render();
    });
  });
  document.querySelectorAll<HTMLButtonElement>("[data-difficulty]").forEach((button) => {
    button.addEventListener("click", () => {
      state.difficulty = button.dataset.difficulty as Difficulty;
      if (state.podium && state.snapshot) sendSettings();
      render();
    });
  });
  document.querySelectorAll<HTMLButtonElement>("[data-rounds]").forEach((button) => {
    button.addEventListener("click", () => {
      state.rounds = Number(button.dataset.rounds);
      render();
    });
  });
  document.querySelector("#create")?.addEventListener("click", () => {
    void unlockAudio();
    send({ type: "create", nickname: state.nickname, difficulty: state.difficulty, category: state.category, rounds: state.rounds, game: state.game, topic: state.topic, subject: state.subject, history: historyPayload() });
  });
  document.querySelector("#join")?.addEventListener("click", () => {
    void unlockAudio();
    send({ type: "join", code: state.joinCode, nickname: state.nickname, history: historyPayload() });
  });
  document.querySelector("#retry-connect")?.addEventListener("click", () => retryConnect());
  document.querySelector("#ready")?.addEventListener("click", () => {
    void unlockAudio();
    const me = you();
    send({ type: "ready", ready: !me?.ready });
    tone("ready");
  });
  document.querySelector<HTMLDetailsElement>(".options")?.addEventListener("toggle", (event) => {
    state.optionsOpen = (event.target as HTMLDetailsElement).open;
  });
  document.querySelectorAll<HTMLButtonElement>("[data-speaker]").forEach((button) => {
    button.addEventListener("click", () => {
      const mode = button.dataset.speaker === "one" ? "one" : "everyone";
      state.optionsOpen = true;
      send({ type: "setSpeaker", mode, playerId: state.playerId });
    });
  });
  document.querySelector("#speaker-pick")?.addEventListener("change", (event) => {
    send({ type: "setSpeaker", mode: "one", playerId: (event.target as HTMLSelectElement).value });
  });
  document.querySelector("#skip-finale")?.addEventListener("click", () => send({ type: "skipFinale" }));
  document.querySelectorAll<HTMLButtonElement>("[data-teams]").forEach((button) => {
    button.addEventListener("click", () => send({ type: "setTeamMode", enabled: button.dataset.teams === "on", count: state.snapshot?.settings.teamCount ?? 2 }));
  });
  document.querySelectorAll<HTMLButtonElement>("[data-team-count]").forEach((button) => {
    button.addEventListener("click", () => send({ type: "setTeamMode", enabled: true, count: Number(button.dataset.teamCount) }));
  });
  document.querySelector("#shuffle-teams")?.addEventListener("click", () => send({ type: "shuffleTeams" }));
  document.querySelectorAll<HTMLButtonElement>("[data-pick-team]").forEach((button) => {
    button.addEventListener("click", () => send({ type: "pickTeam", teamId: button.dataset.pickTeam }));
  });
  document.querySelector("#hint")?.addEventListener("click", () => send({ type: "hint" }));
  document.querySelector("#play-double-it")?.addEventListener("click", () => send({ type: "playDoubleIt" }));
  document.querySelector("#next-forfeit")?.addEventListener("click", () => send({ type: "nextForfeit" }));
  document.querySelectorAll<HTMLButtonElement>("[data-forfeits]").forEach((button) => {
    button.addEventListener("click", () => send({ type: "setForfeits", enabled: button.dataset.forfeits === "on" }));
  });
  document.querySelector("#start")?.addEventListener("click", () => send({ type: "start" }));
  document.querySelector("#copy")?.addEventListener("click", async () => {
    await navigator.clipboard.writeText(`${location.origin}/j/${state.code}`);
    state.notice = "Link copied.";
    render();
  });
  document.querySelector("#share")?.addEventListener("click", async () => {
    const url = `${location.origin}/j/${state.code}`;
    if (navigator.share) await navigator.share({ title: GAME_NAME, text: `Join my ${GAME_NAME} game. Code ${state.code}`, url });
    else {
      await navigator.clipboard.writeText(url);
      state.notice = "Link copied.";
      render();
    }
  });
  document.querySelector("#answer-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    submitCurrentAnswer();
  });
  bindMathPad(() => submitCurrentAnswer());
  document.querySelectorAll<HTMLButtonElement>("[data-react]").forEach((button) => {
    button.addEventListener("click", () => send({ type: "react", text: button.dataset.react }));
  });
  document.querySelector("#again")?.addEventListener("click", () => send({ type: "playAgain" }));
  const answer = document.querySelector<HTMLInputElement>("#answer");
  if (answer && state.snapshot?.phase === "answer" && !you()?.submitted && !answer.value && !mathsNow() && !knowledgeNow()) answer.focus();
}

function submitCurrentAnswer(): void {
  const input = document.querySelector<HTMLInputElement>("#answer");
  if (!input || !state.round || state.snapshot?.phase !== "answer" || you()?.submitted || state.pendingSubmit) return;
  const text = input.value;
  if (!text.trim()) return;
  state.pendingSubmit = {
    code: state.code,
    round: state.round.round,
    answerOpensAt: state.round.answerOpensAt,
    text,
  };
  flushPendingSubmit();
  tone("submit");
  haptic(12);
  render();
}

function sendSettings(): void {
  if (!state.snapshot) return;
  send({
    type: "updateSettings",
    difficulty: state.difficulty,
    category: state.category,
    rounds: state.snapshot.settings.rounds,
    game: state.game,
    topic: state.topic,
    subject: state.subject,
  });
}

function countEarnings(): void {
  const node = document.querySelector<HTMLElement>("[data-earn]");
  if (!node) return;
  const target = Number(node.dataset.earn || "0");
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || target <= 0) {
    node.textContent = String(target);
    return;
  }
  const started = performance.now();
  const tick = (now: number) => {
    if (!node.isConnected) return;
    const t = Math.min(1, (now - started) / 700);
    node.textContent = String(Math.round(target * t));
    if (t < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function paintLetters(): void {
  const host = document.querySelector("[data-letters]");
  const input = document.querySelector<HTMLInputElement>("#answer");
  if (!host || !input || input.inputMode === "numeric") return;
  const letters = [...input.value.toUpperCase()];
  host.innerHTML = letters.length
    ? letters.map((letter) => `<span class="filled">${escapeHtml(letter)}</span>`).join("")
    : `<span></span><span></span><span></span><span></span>`;
}

function fitDock(): void {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const hidden = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
  document.documentElement.style.setProperty("--dock", `${hidden}px`);
}

window.visualViewport?.addEventListener("resize", fitDock);
window.visualViewport?.addEventListener("scroll", fitDock);

function noteAudioLock(): void {
  if (document.visibilityState !== "visible") return;
  if (!state.round?.speak || state.round.waiting || state.round.game === "maths" || state.round.game === "knowledge") return;
  if (!audioNeedsTap()) return;
  state.hearFailed = true;
  render();
}

document.addEventListener("visibilitychange", noteAudioLock);
window.addEventListener("pageshow", noteAudioLock);
window.addEventListener("focus", noteAudioLock);
document.addEventListener("pointerdown", (event) => {
  const target = event.target;
  if (target instanceof Element && target.closest("#tap-hear, [data-hear], #test-sound")) return;
  unlockAudio();
}, true);

const TEST_SOUND_URL = "/audio/32391c55cb8bebeefd6c.mp3";
type HearPress = { type: "test" } | { type: "tap" } | { type: "clip"; kind: "word" | "slow" | "sentence" };
let pendingHear: HearPress | null = null;
let pendingPointerId: number | null = null;
let hearPlayedThisPress = false;
let playedHear: HearPress | null = null;

function playHearClip(url: string): void {
  const token = ++playToken;
  const pendingPlay = playClip(url);
  state.playing = true;
  state.hearFailed = false;
  render();
  void pendingPlay.then((ok) => {
    if (token !== playToken) return;
    state.playing = false;
    if (!ok && !playWasBlocked() && !audioNeedsTap()) state.hearFailed = true;
    render();
  });
}

function hearControl(target: Element): HearPress | null {
  if (target.closest("#test-sound")) return { type: "test" };
  if (!state.round?.speak) return null;
  if (target.closest("#tap-hear")) return { type: "tap" };
  const hear = target.closest<HTMLElement>("[data-hear]");
  if (!hear) return null;
  return { type: "clip", kind: hear.dataset.hear as "word" | "slow" | "sentence" };
}

function playHearPress(press: HearPress): void {
  playedHear = press;
  if (press.type === "test") {
    playHearClip(TEST_SOUND_URL);
    return;
  }
  if (!state.round?.speak) return;
  if (press.type === "tap") {
    void playSequence(state.round, ++playToken);
    return;
  }
  playHearClip(state.round.clips[press.kind].url);
}

function finishHearPress(): void {
  if (!pendingHear || hearPlayedThisPress) return;
  hearPlayedThisPress = true;
  const press = pendingHear;
  pendingHear = null;
  pendingPointerId = null;
  playHearPress(press);
}

document.addEventListener("pointerdown", (event) => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const press = hearControl(target);
  if (!press) return;
  hearPlayedThisPress = false;
  if (event.pointerType === "mouse" || htmlAudioUnlocked()) {
    hearPlayedThisPress = true;
    pendingHear = null;
    pendingPointerId = null;
    playHearPress(press);
    return;
  }
  pendingHear = press;
  pendingPointerId = event.pointerId;
}, true);

document.addEventListener("pointerup", (event) => {
  if (pendingPointerId != null && event.pointerId !== pendingPointerId) return;
  finishHearPress();
}, true);

document.addEventListener("touchend", () => {
  finishHearPress();
  if (!hearPlayedThisPress) unlockAudio();
}, true);

document.addEventListener("pointercancel", (event) => {
  if (pendingPointerId != null && event.pointerId !== pendingPointerId) return;
  pendingHear = null;
  pendingPointerId = null;
  hearPlayedThisPress = false;
}, true);

document.addEventListener("click", (event) => {
  const target = event.target;
  if (hearPlayedThisPress) {
    const blockedPress = playWasBlocked() ? playedHear : null;
    hearPlayedThisPress = false;
    pendingHear = null;
    pendingPointerId = null;
    playedHear = null;
    if (blockedPress) playHearPress(blockedPress);
    return;
  }
  if (pendingHear) {
    finishHearPress();
    return;
  }
  if (target instanceof Element) {
    const press = hearControl(target);
    if (press) {
      playHearPress(press);
      return;
    }
  }
  unlockAudio();
}, true);

window.setInterval(() => {
  paintClock();
  const phase = state.snapshot?.phase;
  if (phase === "countdown" || phase === "reveal" || phase === "leaderboard" || (phase === "answer" && state.round && serverNow() >= state.round.answerClosesAt)) {
    const second = secondsLeft(phaseEnd(), serverNow());
    const timedOut = phase === "answer" && document.querySelector("[data-testid=status-now]")?.textContent !== "Time's up";
    if (second !== state.shownSecond || timedOut) {
      state.shownSecond = second;
      render();
    }
  }
  if (state.snapshot?.phase === "answer" || state.snapshot?.phase === "listen") {
    const timer = document.querySelector<HTMLElement>(".timer-ring");
    const round = state.round;
    if (timer && round && state.snapshot.phase === "answer") {
      const left = Math.max(0, round.answerClosesAt - serverNow());
      const second = Math.ceil(left / 1000);
      timer.textContent = String(second);
      timer.parentElement?.classList.toggle("is-late", second <= 5);
      if (second <= 5 && second > 0 && second !== state.lastTickSecond && !speechIsPlaying()) {
        state.lastTickSecond = second;
        tone("tick");
      }
    }
  }
  if (state.podium && serverNow() < state.podium.finaleEndsAt) {
    const beat = Math.floor((serverNow() - state.podium.finaleStartsAt) / 280);
    if (beat !== state.finaleBeat) {
      state.finaleBeat = beat;
      const span = Math.max(1, state.podium.finaleEndsAt - state.podium.finaleStartsAt);
      const step = (serverNow() - state.podium.finaleStartsAt) / span;
      if (step < 0.18) tone("drum");
      if (step >= 0.74 && beat % 4 === 0) tone("win");
      // Redraw only when a place is revealed, so Skip stays put under a finger and the confetti can fall.
      const stage = FINALE_STEPS.filter((mark) => step >= mark).length;
      if (stage !== state.finaleStage || !document.querySelector("[data-testid=finale]")) {
        state.finaleStage = stage;
        render();
      }
    }
  } else if (state.podium && document.querySelector("[data-testid=finale]")) {
    render();
  }
}, 200);

if (codeFromLocation()) {
  state.joinCode = codeFromLocation();
  state.screen = "join";
}

void fetch("/knowledge").then((response) => response.json()).then((body: { subjects?: { id: string; label: string }[] }) => {
  state.knowledgeSubjects = body.subjects ?? [];
  if (state.screen === "create") render();
}).catch(() => undefined);

render();
connect();
void isUnlocked;

(window as unknown as { __whizzlebee?: unknown }).__whizzlebee = {
  closeSocket() {
    socket?.close();
  },
  holdRejoin(hold: boolean) {
    holdRejoin = hold;
    if (!hold && heldJoin) {
      const message = heldJoin;
      heldJoin = null;
      send(message);
    }
  },
  seatReady() {
    return seatReady;
  },
};
