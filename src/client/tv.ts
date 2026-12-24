import "./tv.css";
import QRCode from "qrcode";
import { CATEGORIES } from "../shared/constants";
import { teamHeadline } from "../shared/headline";
import { spellingLine } from "../shared/matching";
import { subjectLabel } from "../shared/knowledge";
import { formatSeconds } from "../shared/maths";
import type { Award, LeaderboardRow, LobbySnapshot, PublicPlayer, RevealAttempt } from "../shared/protocol";
import {
  clipFrom,
  extrasFrom,
  readNumber,
  readPlayers,
  readString,
  type TvExtras,
  type TvRound,
} from "../shared/tv";
import { paintStatusClock, scoresCountdownLabel, secondsLeft, type StatusModel } from "./status";
import { GAME_NAME } from "../shared/brand";
import { avatarHtml, beeSvg, fitLogo, logoSvg } from "./bee";
import { sceneHtml } from "./scene";
import {
  audioNeedsTap,
  isUnlocked,
  playClip,
  preload,
  speechIsPlaying,
  stopSpeech,
  tone,
  unlockAudio,
} from "./audio";

type Gate = "code" | "watch" | "missing" | "ended";

const root = document.querySelector<HTMLDivElement>("#tv")!;
const state = {
  gate: "code" as Gate,
  typedCode: "",
  error: "",
  notice: "",
  snapshot: null as LobbySnapshot | null,
  round: null as TvRound | null,
  reveal: null as null | {
    word: string;
    sentence: string;
    accepted: string[];
    attempts: RevealAttempt[];
    prompt: string;
    answer: string;
    working: string;
    fastest: { nickname: string; elapsedMs: number }[];
    maths: boolean;
    knowledge: boolean;
    fact: string;
  },
  mathPrompt: "",
  board: null as LeaderboardRow[] | null,
  podium: null as null | { rows: LeaderboardRow[]; awards: Award[]; words: { word: string; sentence: string; accepted: string[] }[]; finaleStartsAt: number; finaleEndsAt: number; game?: string; questions?: { prompt: string; answer: number; working: string }[]; knowledge?: { question: string; answer: string; fact: string }[]; forfeit?: { text: string; names: string[]; playerIds: string[]; teamName?: string } | null },
  extras: {} as TvExtras,
  submittedNames: [] as string[],
  reactions: [] as string[],
  clockOffset: 0,
  soundOn: false,
  hearFailed: false,
  playing: false,
  lastPhase: "",
  lastPaused: false,
  finaleBeat: -1,
  finaleStage: -1,
  seenPlayers: 0,
  upcomingFinal: false,
  nextAt: null as number | null,
  codeSlot: 0,
  submittedOrder: [] as string[],
  sawTimeUp: false,
};

let socket: WebSocket | null = null;
let reconnectTimer = 0;
let pingTimer = 0;
let playToken = 0;
let watchingCode = "";

function serverNow(): number {
  if (state.snapshot?.paused && state.snapshot.pausedAt != null) return state.snapshot.pausedAt;
  return Date.now() + state.clockOffset;
}

function codeFromLocation(): string {
  const path = location.pathname.match(/^\/tv\/([A-Za-z0-9]+)/);
  return path?.[1] ? path[1].toUpperCase() : "";
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

function connect(): void {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  socket = new WebSocket(`${proto}://${location.host}/ws`);
  socket.addEventListener("open", () => {
    if (watchingCode) send({ type: "watch", code: watchingCode });
    window.clearTimeout(pingTimer);
    ping();
    render();
  });
  socket.addEventListener("message", (event) => {
    let parsed: unknown;
    try {
      parsed = JSON.parse(String(event.data));
    } catch {
      return;
    }
    onMessage(parsed);
  });
  socket.addEventListener("close", () => {
    socket = null;
    window.clearTimeout(reconnectTimer);
    reconnectTimer = window.setTimeout(connect, 700);
    if (state.snapshot && state.gate === "watch") {
      state.notice = "Reconnecting…";
      render();
    }
  });
}

function ping(): void {
  if (socket?.readyState === 1) send({ type: "ping", t: Date.now() });
  window.clearTimeout(pingTimer);
  pingTimer = window.setTimeout(ping, 4000);
}

function send(message: object): void {
  if (socket?.readyState === 1) socket.send(JSON.stringify(message));
}

function watch(code: string): void {
  watchingCode = code.trim().toUpperCase();
  state.typedCode = watchingCode;
  state.gate = "watch";
  state.error = "";
  state.notice = "";
  history.replaceState(null, "", `/tv/${watchingCode}`);
  if (socket?.readyState === 1) send({ type: "watch", code: watchingCode });
  render();
}

function onMessage(raw: unknown): void {
  if (!raw || typeof raw !== "object") return;
  const message = raw as Record<string, unknown>;
  const type = readString(message.type);
  if (!type) return;
  state.extras = { ...state.extras, ...extrasFrom(message), ...extrasFrom(message.snapshot) };

  if (type === "pong") {
    const t = readNumber(message.t);
    const rtt = Date.now() - t;
    state.clockOffset = readNumber(message.serverNow) - (t + rtt / 2);
    return;
  }
  if (type === "error") {
    const code = readString(message.code);
    state.error = readString(message.message, "That room could not be opened.");
    state.gate = code === "missing" || code === "bad-code" ? "missing" : state.gate;
    if (state.gate === "missing") state.snapshot = null;
    render();
    return;
  }
  if (type === "roomGone") {
    stopSpeech();
    state.gate = "ended";
    state.snapshot = null;
    state.round = null;
    state.reveal = null;
    state.board = null;
    state.podium = null;
    state.error = readString(message.message, "This room has ended.");
    if (state.error === "The host ended the game") {
      state.gate = "code";
      state.typedCode = "";
      watchingCode = "";
      history.replaceState(null, "", "/tv");
    }
    render();
    return;
  }
  if (type === "watching") {
    state.gate = "watch";
    state.error = "";
    return;
  }
  if (type === "notice") {
    state.notice = readString(message.message);
    render();
    return;
  }
  if (type === "state") {
    const snapshot = message.snapshot as LobbySnapshot | undefined;
    if (!snapshot || typeof snapshot !== "object") return;
    state.snapshot = snapshot;
    state.clockOffset = readNumber(snapshot.serverNow, Date.now()) - Date.now();
    state.gate = "watch";
    state.notice = state.notice === "Reconnecting…" ? "" : state.notice;
    if (snapshot.phase === "lobby" || snapshot.phase === "countdown") {
      state.round = null;
      state.reveal = null;
      state.board = null;
      if (snapshot.phase === "lobby") state.podium = null;
    }
    const count = readPlayers(snapshot).length;
    if (count > state.seenPlayers && state.seenPlayers > 0 && state.soundOn) tone("join");
    state.seenPlayers = count;
    if (snapshot.paused) stopSpeech();
    if (state.lastPaused && !snapshot.paused && snapshot.phase === "listen" && state.round?.speak) void beginRoundAudio(state.round);
    state.lastPaused = Boolean(snapshot.paused);
    if (snapshot.phase === "countdown" && state.lastPhase !== "countdown" && state.soundOn && !snapshot.paused) tone("countdown");
    state.lastPhase = snapshot.phase;
    render();
    return;
  }
  if (type === "round") {
    const clips = (message.clips ?? {}) as Record<string, unknown>;
    const round: TvRound = {
      round: readNumber(message.round),
      total: readNumber(message.total),
      final: Boolean(message.final),
      categoryLabel: readString(message.categoryLabel),
      clips: { word: clipFrom(clips.word), slow: clipFrom(clips.slow), sentence: clipFrom(clips.sentence) },
      playAt: readNumber(message.playAt),
      answerOpensAt: readNumber(message.answerOpensAt),
      answerClosesAt: readNumber(message.answerClosesAt),
      serverNow: readNumber(message.serverNow, Date.now()),
      speak: Boolean(message.speak),
      speakerName: typeof message.speakerName === "string" ? message.speakerName : null,
      answered: typeof message.answered === "number" ? message.answered : undefined,
      answering: typeof message.answering === "number" ? message.answering : undefined,
      prompt: readString(message.prompt) || undefined,
      game: readString(message.game) || undefined,
    };
    const sameRound = Boolean(state.round && state.round.round === round.round && state.round.answerOpensAt === round.answerOpensAt);
    const becameSpeaker = round.speak && !state.round?.speak;
    state.round = round;
    state.mathPrompt = readString(message.prompt) || extrasFrom(message).maths?.prompt || "";
    state.reveal = null;
    state.board = null;
    state.podium = null;
    state.upcomingFinal = false;
    if (!sameRound) {
      state.submittedNames = [];
      state.submittedOrder = [];
      state.sawTimeUp = false;
      state.notice = "";
    }
    render();
    if (!sameRound || becameSpeaker) void beginRoundAudio(round);
    return;
  }
  if (type === "submitted") {
    const nickname = readString(message.nickname);
    if (nickname && !state.submittedNames.includes(nickname)) {
      state.submittedNames.push(nickname);
      state.submittedOrder.push(nickname);
    }
    render();
    return;
  }
  if (type === "reveal") {
    stopSpeech();
    const fastest = Array.isArray(message.fastest)
      ? message.fastest.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const row = item as { nickname?: unknown; elapsedMs?: unknown };
        const nickname = readString(row.nickname);
        return nickname ? [{ nickname, elapsedMs: readNumber(row.elapsedMs) }] : [];
      })
      : [];
    state.reveal = {
      word: readString(message.word),
      sentence: readString(message.sentence),
      accepted: Array.isArray(message.accepted) ? message.accepted.filter((item): item is string => typeof item === "string") : [],
      attempts: Array.isArray(message.attempts) ? message.attempts as RevealAttempt[] : [],
      prompt: readString(message.prompt) || state.mathPrompt,
      answer: message.game === "knowledge"
        ? readString(message.knowledgeAnswer)
        : typeof message.answer === "number" ? String(message.answer) : readString(message.answer),
      working: readString(message.working),
      fastest,
      maths: message.game === "maths" || typeof message.answer === "number",
      knowledge: message.game === "knowledge",
      fact: readString(message.fact),
    };
    state.board = null;
    if (state.soundOn) tone("good");
    render();
    return;
  }
  if (type === "leaderboard") {
    state.board = Array.isArray(message.rows) ? message.rows as LeaderboardRow[] : [];
    state.reveal = null;
    state.upcomingFinal = Boolean(message.upcomingFinal);
    state.nextAt = readNumber(message.nextAt, Date.now());
    render();
    return;
  }
  if (type === "podium") {
    state.podium = {
      rows: Array.isArray(message.rows) ? message.rows as LeaderboardRow[] : [],
      awards: Array.isArray(message.awards) ? message.awards as Award[] : [],
      words: Array.isArray(message.words) ? message.words as { word: string; sentence: string; accepted: string[] }[] : [],
      finaleStartsAt: readNumber(message.finaleStartsAt, Date.now()),
      finaleEndsAt: readNumber(message.finaleEndsAt, Date.now()),
      game: readString(message.game) || undefined,
      questions: Array.isArray(message.questions) ? message.questions as { prompt: string; answer: number; working: string }[] : undefined,
      knowledge: Array.isArray(message.knowledge) ? message.knowledge as { question: string; answer: string; fact: string }[] : undefined,
      forfeit: message.forfeit && typeof message.forfeit === "object" ? message.forfeit as { text: string; names: string[]; playerIds: string[]; teamName?: string } : null,
    };
    state.board = null;
    state.round = null;
    state.finaleBeat = -1;
    state.finaleStage = -1;
    render();
    return;
  }
  if (type === "reaction") {
    const nickname = readString(message.nickname);
    const text = readString(message.text);
    if (!nickname || !text) return;
    state.reactions.push(`${nickname}: ${text}`);
    render();
    window.setTimeout(() => {
      state.reactions.shift();
      render();
    }, 2200);
  }
}

async function beginRoundAudio(round: TvRound): Promise<void> {
  const token = ++playToken;
  if (!round.speak) return;
  await preload([round.clips.word, round.clips.sentence, round.clips.slow]);
  if (token !== playToken) return;
  if (!state.soundOn || audioNeedsTap()) {
    state.hearFailed = true;
    render();
    return;
  }
  const wait = round.playAt - serverNow();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  if (token !== playToken) return;
  await playSequence(round, token);
}

async function playSequence(round: TvRound, token: number): Promise<void> {
  state.playing = true;
  state.hearFailed = false;
  render();
  const steps = [round.clips.word.url, round.clips.sentence.url, round.clips.word.url];
  for (const url of steps) {
    if (token !== playToken) return;
    const ok = await playClip(url);
    if (!ok) {
      state.hearFailed = true;
      state.playing = false;
      render();
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 280));
  }
  state.playing = false;
  render();
}

function players(): PublicPlayer[] {
  return readPlayers(state.snapshot);
}

function answeredCount(): { answered: number; answering: number } {
  if (state.round?.answered != null && state.round.answering != null) {
    const live = players().filter((player) => !player.waiting);
    return {
      answered: Math.max(state.round.answered, live.filter((player) => player.submitted).length, state.submittedNames.length),
      answering: state.round.answering || live.length,
    };
  }
  const live = players().filter((player) => !player.waiting);
  return { answered: live.filter((player) => player.submitted).length, answering: live.length };
}

function knowledgeGame(): boolean {
  return state.snapshot?.settings.game === "knowledge" || state.round?.game === "knowledge" || Boolean(state.reveal?.knowledge) || state.podium?.game === "knowledge";
}

function questionGame(): boolean {
  return knowledgeGame() || state.snapshot?.settings.game === "maths" || state.round?.game === "maths" || Boolean(state.reveal?.maths);
}

function labelFor(snap: LobbySnapshot): string {
  const difficulty = snap.settings.difficulty ? snap.settings.difficulty[0]!.toUpperCase() + snap.settings.difficulty.slice(1) : "";
  if (snap.settings.game === "knowledge") return `${difficulty} · ${subjectLabel(snap.settings.subject ?? "mix")} · ${snap.settings.rounds} rounds`;
  if (snap.settings.game === "maths") return `${difficulty} · Quick Maths · ${snap.settings.rounds} rounds`;
  const category = CATEGORIES.find((item) => item.id === snap.settings.category)?.label ?? snap.settings.category;
  return `${difficulty} · ${category} · ${snap.settings.rounds} rounds`;
}

function joinUrl(code: string): string {
  return `${location.origin}/j/${code}`;
}

function shownAddress(code: string): string {
  return joinUrl(code).replace(/^https?:\/\//, "");
}

function noScore(rows: LeaderboardRow[]): boolean {
  return rows.length === 0 || rows.every((row) => row.score === 0);
}

function winnersOf(rows: LeaderboardRow[]): LeaderboardRow[] {
  if (noScore(rows)) return [];
  const top = rows[0]?.score;
  if (top == null) return [];
  return rows.filter((row) => row.score === top);
}

function placeGroups(rows: LeaderboardRow[]): LeaderboardRow[][] {
  const groups: LeaderboardRow[][] = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (last && last[0]!.score === row.score) last.push(row);
    else groups.push([row]);
  }
  return groups;
}

function sharedRank(rows: LeaderboardRow[], index: number): number {
  let rank = 1;
  for (let i = 1; i <= index; i++) {
    if (rows[i]!.score !== rows[i - 1]!.score) rank = i + 1;
  }
  return rank;
}

function winnerLabel(rows: LeaderboardRow[]): string {
  if (noScore(rows)) return "No points this time. Play again?";
  const winners = winnersOf(rows);
  if (winners.length === 1) return `${escapeHtml(winners[0]!.nickname)} wins!`;
  if (winners.length <= 3) return `${winners.map((row) => escapeHtml(row.nickname)).join(" and ")} win!`;
  return `${winners.length} players tied!`;
}

function lobbyColumns(count: number): number {
  if (count <= 2) return Math.max(count, 1);
  if (count <= 6) return 3;
  if (count <= 12) return 4;
  return 5;
}

function teamsNow(): { id: string; name: string; score: number }[] {
  return state.snapshot?.settings.teamMode ? state.extras.teams ?? state.snapshot.teams ?? [] : [];
}

/** In a team game the winning team gets the big moment, even when the top scorer plays for the other side. */
function winningTeams(): { id: string; name: string; score: number }[] {
  const teams = teamsNow();
  const top = Math.max(0, ...teams.map((team) => team.score));
  return top > 0 ? teams.filter((team) => team.score === top) : [];
}

function teamsHtml(): string {
  const teams = teamsNow();
  if (!teams.length) return "";
  return `<ol class="tv-teams">${teams.map((team) => `<li><span>${escapeHtml(team.name)}</span><strong>${team.score}</strong></li>`).join("")}</ol>`;
}

function playerId(nickname: string): string {
  return players().find((player) => player.nickname === nickname)?.id ?? nickname;
}

function tilesHtml(value: string): string {
  return `<div class="tv-tiles" data-testid="tv-reveal-word">${[...value].map((char) => `<span class="tv-tile">${escapeHtml(char)}</span>`).join("")}</div>`;
}

function denseClass(count: number): string {
  return count > 8 ? " dense" : "";
}

function inReceiver(): boolean {
  return Boolean((navigator as unknown as { presentation?: { receiver?: unknown } }).presentation?.receiver);
}

function soundGateHtml(): string {
  if (inReceiver()) {
    return state.soundOn && isUnlocked() ? "" : `<div class="tv-sound-dock"><p class="tv-note" data-testid="tv-muted">Sound is muted.</p></div>`;
  }
  if (state.soundOn && isUnlocked()) return "";
  return `<div class="tv-sound-dock"><p>The TV is muted.</p><button class="tv-sound" id="tv-sound" type="button">Turn sound on</button></div>`;
}

function render(): void {
  const home = state.gate !== "watch" || state.snapshot?.phase === "lobby" || !state.snapshot;
  root.innerHTML = `
    ${sceneHtml(home)}
    <div class="tv-shell">
      <header class="tv-top">
        <div class="tv-brand">
          ${beeSvg({ id: "mascot", mood: state.podium ? "crowned" : "idle", size: 88, title: GAME_NAME, mascot: true })}
          ${logoSvg(GAME_NAME)}
        </div>
        <div class="tv-top-meta">${state.snapshot ? `Room ${escapeHtml(state.snapshot.code)}` : "TV screen"}</div>
        ${state.gate === "watch" ? soundGateHtml() : ""}
      </header>
      <main class="tv-main"><div class="tv-panel">${state.snapshot?.paused ? `<p class="tv-paused" data-testid="tv-paused">Paused by ${escapeHtml(state.snapshot.pausedBy || "the host")}</p>` : ""}${screenHtml()}</div></main>
      <div class="tv-floaters">${state.reactions.map((item) => `<div>${escapeHtml(item)}</div>`).join("")}</div>
    </div>
  `;
  document.body.classList.toggle("tv-finale", Boolean(state.podium && serverNow() < state.podium.finaleEndsAt));
  fitLogo();
  document.querySelectorAll(".fairy").forEach((node) => node.setAttribute("preserveAspectRatio", "none"));
  bind();
  if (state.gate === "code" || state.gate === "missing" || state.gate === "ended") {
    const input = document.querySelector<HTMLInputElement>("#tv-code");
    input?.focus();
    input?.setSelectionRange(state.codeSlot, state.codeSlot);
  }
  if (state.snapshot?.phase === "lobby") {
    void drawQr();
    window.setTimeout(() => void drawQr(), 60);
  }
}

window.addEventListener("resize", () => {
  if (state.snapshot?.phase === "lobby") void drawQr();
});

function tvStatus(): StatusModel {
  const snap = state.snapshot!;
  const maths = snap.settings.game === "maths" || snap.settings.game === "knowledge";
  const ends = snap.phase === "leaderboard" ? (state.nextAt ?? snap.phaseEndsAt ?? null) : (snap.phaseEndsAt ?? null);
  const seconds = secondsLeft(ends, serverNow());
  if (snap.phase === "lobby") {
    const waiting = players().filter((player) => player.connected && !player.ready).length;
    return { now: "Lobby", next: waiting ? `Waiting for ${waiting} to tap ready.` : "Everyone here is ready.", announce: "Lobby.", progress: "", endsAt: null, spanMs: null, count: null };
  }
  if (snap.phase === "countdown") return { now: "Starting", next: "Get ready.", announce: "Starting.", progress: "", endsAt: snap.countdownEndsAt, spanMs: 4000, count: secondsLeft(snap.countdownEndsAt, serverNow()) };
  if (snap.phase === "listen") return { now: "Listen", next: "Timer starts after the reading.", announce: "Listen.", progress: state.round ? `Round ${state.round.round} of ${state.round.total}` : "", endsAt: state.round?.answerOpensAt ?? null, spanMs: null, count: secondsLeft(state.round?.answerOpensAt, serverNow()) };
  if (snap.phase === "answer") {
    const closed = state.round != null && serverNow() >= state.round.answerClosesAt;
    if (closed) return { now: "Time's up", next: "Answers next.", announce: "Time's up.", progress: "", endsAt: null, spanMs: null, count: null };
    return { now: maths ? "Question" : "Spell it", next: `${secondsLeft(state.round?.answerClosesAt, serverNow())} seconds left.`, announce: "Answer now.", progress: state.round ? `Round ${state.round.round} of ${state.round.total}` : "", endsAt: state.round?.answerClosesAt ?? null, spanMs: null, count: secondsLeft(state.round?.answerClosesAt, serverNow()) };
  }
  if (snap.phase === "reveal") return { now: "Answers", next: seconds ? `Scores in ${seconds}.` : "Scores next.", announce: "Answers.", progress: "", endsAt: snap.phaseEndsAt ?? null, spanMs: 7000, count: secondsLeft(snap.phaseEndsAt, serverNow()) };
  if (snap.phase === "leaderboard") {
    const label = scoresCountdownLabel(maths, state.upcomingFinal, seconds);
    return { now: label, next: "Next round soon.", announce: "Scores.", progress: snap.roundIndex && snap.roundTotal ? `Round ${Math.min(snap.roundIndex + 1, snap.roundTotal)} of ${snap.roundTotal}` : "", endsAt: ends, spanMs: 6000, count: seconds };
  }
  return { now: "That's the game", next: "The host can start another game.", announce: "That's the game.", progress: "", endsAt: null, spanMs: null, count: null };
}

function screenHtml(): string {
  if (state.gate === "code") return codeHtml();
  if (state.gate === "missing") return goneHtml("No game with that code.", "Check the code on a phone, then try again.");
  if (state.gate === "ended") return goneHtml(state.error || "This room has ended.", "Open a new room on a phone if you want another game.");
  const snap = state.snapshot;
  if (!snap) return `<p class="tv-lede">Finding the room…</p>${state.error ? `<p class="tv-error">${escapeHtml(state.error)}</p>` : ""}`;
  if (state.podium || snap.phase === "podium") return podiumHtml();
  if (state.board || snap.phase === "leaderboard") return boardHtml();
  if (state.reveal || snap.phase === "reveal") return revealHtml();
  if (snap.phase === "countdown") return countdownHtml();
  if (state.round && (snap.phase === "listen" || snap.phase === "answer")) return roundHtml();
  return lobbyHtml();
}

function codeChars(code: string): string[] {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 5).padEnd(5, " ").split("");
}

function codeSlotsHtml(code: string): string {
  return `<div class="tv-code-slots" aria-hidden="true">${codeChars(code).map((char, index) => {
    const filled = Boolean(char.trim());
    return `<span data-slot="${index}" class="${filled ? "on" : ""}${index === state.codeSlot ? " active" : ""}">${filled ? escapeHtml(char) : ""}</span>`;
  }).join("")}</div>`;
}

function paintCodeSlots(code: string): void {
  const slots = document.querySelectorAll<HTMLElement>(".tv-code-slots [data-slot]");
  const chars = codeChars(code);
  slots.forEach((slot, index) => {
    const char = chars[index] ?? " ";
    slot.textContent = char.trim() ? char : "";
    slot.classList.toggle("on", Boolean(char.trim()));
    slot.classList.toggle("active", index === state.codeSlot);
  });
}

function codeHtml(): string {
  return `
    <section class="tv-gate">
      <p class="tv-kicker">Big screen</p>
      <h1>Show a room</h1>
      <p class="tv-lede">Type the room code from a phone. This screen never joins as a player.</p>
      <p class="tv-do">Use the arrow keys to change a letter, then Open the room.</p>
      <form id="tv-code-form" class="tv-code-form">
        <label class="tv-code-label">
          <span>Room code</span>
          ${codeSlotsHtml(state.typedCode)}
          <input id="tv-code" type="text" maxlength="6" value="${escapeHtml(state.typedCode)}" autocapitalize="characters" autocomplete="off" spellcheck="false" />
        </label>
        <button type="submit">Open the room</button>
      </form>
      ${state.error ? `<p class="tv-error">${escapeHtml(state.error)}</p>` : ""}
    </section>
  `;
}

function goneHtml(title: string, detail: string): string {
  return `
    <section class="tv-gate" data-testid="tv-gone">
      <p class="tv-kicker">TV screen</p>
      <h1>${escapeHtml(title)}</h1>
      <p class="tv-lede">${escapeHtml(detail)}</p>
      <form id="tv-code-form" class="tv-code-form">
        <label class="tv-code-label">
          <span>Room code</span>
          ${codeSlotsHtml(state.typedCode)}
          <input id="tv-code" type="text" maxlength="6" value="${escapeHtml(state.typedCode)}" autocapitalize="characters" autocomplete="off" spellcheck="false" />
        </label>
        <button type="submit">Try another code</button>
      </form>
    </section>
  `;
}

function playerCardHtml(player: PublicPlayer): string {
  return `
    <li class="tv-player ${player.ready ? "is-ready" : ""} ${player.connected ? "" : "is-away"}">
      ${avatarHtml(player.id, player.ready ? "cheering" : "idle", 72)}
      <span class="tv-player-name">${escapeHtml(player.nickname)}</span>
      <span class="tv-player-meta">${player.connected ? (player.ready ? "Ready" : "Not ready") : "Away"}${player.host ? " · Host" : ""}</span>
    </li>`;
}

function lobbyRosterHtml(): string {
  const roster = players();
  const teams = teamsNow();
  if (teams.length) {
    const cols = Math.min(4, Math.max(2, teams.length));
    return `<div class="tv-team-groups" style="grid-template-columns: repeat(${cols}, minmax(0, 1fr))">${teams.map((team) => {
      const members = roster.filter((player) => player.teamId === team.id);
      const memberCols = members.length > 2 ? 2 : 1;
      return `<section class="tv-team-group">
        <h3><span>${escapeHtml(team.name)}</span><strong>${team.score}</strong></h3>
        <ul class="tv-players${denseClass(members.length)}" style="grid-template-columns: repeat(${memberCols}, minmax(0, 1fr))">${members.map(playerCardHtml).join("")}</ul>
      </section>`;
    }).join("")}</div>`;
  }
  const few = roster.length <= 4 ? " few" : "";
  return `<ul class="tv-players${denseClass(roster.length)}${few}" style="grid-template-columns: repeat(${lobbyColumns(roster.length)}, minmax(0, 1fr))">${roster.map(playerCardHtml).join("")}</ul>`;
}

function lobbyHtml(): string {
  const snap = state.snapshot!;
  const ready = players().filter((player) => player.connected && player.ready).length;
  const here = players().filter((player) => player.connected).length;
  const waiting = players().filter((player) => player.connected && !player.ready).length;
  return `
    <section class="tv-lobby">
      <div class="tv-lobby-code">
        <p class="tv-kicker">Room code</p>
        <div class="tv-code" data-testid="tv-room-code">${escapeHtml(snap.code)}</div>
        <p class="tv-join">${escapeHtml(shownAddress(snap.code))}</p>
        <p class="tv-note">${escapeHtml(labelFor(snap))}</p>
        <p class="tv-do">${waiting ? "Get ready on your phone." : "Everyone here is ready."}</p>
        <p class="tv-note">${ready} of ${here} ready</p>
        ${tvDoubleItHtml()}
        ${state.notice ? `<p class="tv-note">${escapeHtml(state.notice)}</p>` : ""}
        <div class="tv-qr-slot"><canvas class="tv-qr" id="tv-qr" width="420" height="420" aria-label="QR code for the join link"></canvas></div>
      </div>
      <div class="tv-lobby-players">
        <h2>In the room</h2>
        ${lobbyRosterHtml()}
      </div>
    </section>
  `;
}

function countdownHtml(): string {
  const ends = state.snapshot?.countdownEndsAt ?? serverNow();
  const left = Math.max(0, Math.ceil((ends - serverNow()) / 1000));
  const maths = state.snapshot?.settings.game === "maths";
  const live = players().filter((player) => !player.waiting);
  return `
    <section class="tv-stage">
      <div class="tv-ready">
        <p class="tv-kicker">Get ready</p>
        <div class="tv-count" data-testid="tv-countdown">${left || "Go"}</div>
        <p class="tv-do">${maths || knowledgeGame() ? "The first question is next. Answer on your phone." : "Listen for the word. Spell it on your phone."}</p>
        ${tvDoubleItHtml()}
      </div>
      <ul class="tv-answer-pips${denseClass(live.length)}" style="grid-template-columns: repeat(${Math.min(live.length > 12 ? 5 : 6, Math.max(live.length, 1))}, minmax(0, 1fr))">
        ${live.map((player) => `<li>${avatarHtml(player.id, "listening", 64)}<span>${escapeHtml(player.nickname)}</span></li>`).join("")}
      </ul>
    </section>
  `;
}

function roundHtml(): string {
  const round = state.round!;
  const snap = state.snapshot!;
  const maths = snap.settings.game === "maths" || snap.settings.game === "knowledge" || state.round?.game === "knowledge";
  const open = snap.phase === "answer";
  const closed = open && serverNow() >= round.answerClosesAt;
  const leftMs = Math.max(0, round.answerClosesAt - serverNow());
  const total = Math.max(1, round.answerClosesAt - round.answerOpensAt);
  const width = open ? Math.max(0, Math.min(100, (leftMs / total) * 100)) : 100;
  const seconds = Math.ceil(leftMs / 1000);
  const counts = answeredCount();
  const live = players().filter((player) => !player.waiting);
  const prompt = state.mathPrompt || state.extras.maths?.prompt || "";
  const heading = closed ? "Time's up" : maths ? (open ? "Work it out" : "Get ready") : open ? "Spell it" : "Listen";
  const doing = closed
    ? "Answers are closed. Look at your phone."
    : maths
      ? (open ? "Type the answer on your phone." : "The question is coming.")
      : open
        ? "Type the word on your phone."
        : round.speak
          ? (state.playing ? "Listen. The TV is reading the word." : "Listen. The word, then a sentence, then the word again.")
          : round.speakerName
            ? `Listen to ${escapeHtml(round.speakerName)}.`
            : "Listen on your phone. The word is being read.";
  return `
    <section class="tv-stage">
      <div class="tv-round-head">
        <span>Round ${round.round} of ${round.total}${round.final ? " · double points" : ""}</span>
        <span>${escapeHtml(round.categoryLabel)}</span>
      </div>
      ${round.final ? `<p class="tv-kicker" data-testid="tv-double-points">${maths ? "Last question. Double points." : "Last word. Double points."}</p>` : ""}
      ${tvDoubleItHtml()}
      <div class="tv-hero">
        <div>
          <h1>${knowledgeGame() && !closed ? "Question" : heading}</h1>
          <p class="tv-do">${knowledgeGame() && !closed ? "Read the question, then type the answer on your phone." : doing}</p>
          ${maths && prompt ? `<p class="tv-maths-sum" data-testid="${knowledgeGame() ? "tv-question" : "tv-maths-prompt"}">${escapeHtml(prompt)}</p>` : ""}
          ${state.hearFailed && round.speak ? `<button class="tv-hear" id="tv-hear" type="button">Tap to hear the word</button>` : ""}
          ${open ? `<div class="tv-timer" aria-hidden="true"><i style="transform: scaleX(${width / 100})"></i></div>` : ""}
        </div>
        <div class="tv-seconds" data-testid="tv-timer">${open ? seconds : ""}</div>
      </div>
      <div>
        <p class="tv-answered" data-testid="tv-answered">${counts.answered} of ${counts.answering} answered</p>
        ${teamsHtml()}
        <ul class="tv-answer-pips${denseClass(live.length)}" style="grid-template-columns: repeat(${Math.min(live.length > 12 ? 5 : 6, Math.max(live.length, 1))}, minmax(0, 1fr))">
          ${live.map((player) => {
            const answered = player.submitted || state.submittedNames.includes(player.nickname);
            return `<li class="${answered ? "in" : "wait"}">${avatarHtml(player.id, answered ? "cheering" : "listening", 64)}<span>${escapeHtml(player.nickname)}</span><span class="tv-pip-state">${answered ? "Answered" : "Waiting"}</span></li>`;
          }).join("")}
        </ul>
        ${state.notice ? `<p class="tv-note">${escapeHtml(state.notice)}</p>` : ""}
      </div>
    </section>
  `;
}

function fastestNames(reveal: NonNullable<typeof state.reveal>): string[] {
  if (reveal.fastest.length) {
    const best = reveal.fastest[0]!;
    return reveal.fastest.filter((entry) => entry.elapsedMs === best.elapsedMs).map((entry) => entry.nickname);
  }
  const ranked = reveal.attempts
    .filter((attempt) => attempt.correct && attempt.elapsedMs != null)
    .sort((a, b) => (a.elapsedMs ?? 0) - (b.elapsedMs ?? 0));
  if (ranked.length) {
    const best = ranked[0]!.elapsedMs;
    return ranked.filter((attempt) => attempt.elapsedMs === best).map((attempt) => attempt.nickname);
  }
  const first = state.submittedOrder.find((name) => reveal.attempts.some((attempt) => attempt.correct && attempt.nickname === name));
  return first ? [first] : [];
}

function fastestHtml(reveal: NonNullable<typeof state.reveal>): string {
  const got = reveal.attempts.filter((attempt) => attempt.correct).map((attempt) => attempt.nickname);
  if (!got.length) return `<p class="tv-do">Nobody got it this time.</p>`;
  const fastest = fastestNames(reveal);
  return `
    <p class="tv-do">Got it: ${escapeHtml(got.join(", "))}</p>
    ${fastest.length ? `<p class="tv-fastest">Fastest: ${escapeHtml(fastest.join(" and "))}</p>` : ""}
  `;
}

function revealHtml(): string {
  const reveal = state.reveal;
  if (!reveal) return `<p class="tv-lede">Marking the answers…</p>`;
  if (reveal.knowledge) {
    const first = reveal.fastest[0];
    const leaders = first ? reveal.fastest.filter((entry) => entry.elapsedMs === first.elapsedMs).map((entry) => entry.nickname) : [];
    const line = !first ? "Nobody got it right." : `First: ${leaders.join(" and ")}, ${formatSeconds(first.elapsedMs)} seconds`;
    return `
    <section class="tv-stage">
      <div class="tv-reveal-head">
        <p class="tv-kicker">The question</p>
        <p class="tv-lede" data-testid="tv-question">${escapeHtml(reveal.prompt)}</p>
        <p class="tv-kicker">The answer</p>
        <div class="tv-knowledge-answer" data-testid="tv-reveal-answer">${escapeHtml(reveal.answer)}</div>
        <p class="tv-lede" data-testid="tv-knowledge-fact">${escapeHtml(reveal.fact)}</p>
        <p class="tv-note">${escapeHtml(line)}</p>
      </div>
      ${teamsHtml()}
      <ul class="tv-reveal-list">
        ${reveal.attempts.map((attempt) => `
          <li class="${attempt.correct ? "ok" : "miss"}">
            ${avatarHtml(attempt.playerId || playerId(attempt.nickname), attempt.correct ? "cheering" : "wincing", 56)}
            <span>${escapeHtml(attempt.nickname)} · ${escapeHtml(attempt.attempt || "No answer")}</span>
            <span>${attempt.correct ? `+${attempt.points}` : "0"}</span>
          </li>`).join("")}
      </ul>
      ${tvDoubleRevealHtml(reveal.attempts)}
    </section>
  `;
  }
  const shown = reveal.maths ? reveal.answer : reveal.word;
  return `
    <section class="tv-stage">
      <div class="tv-reveal-head">
        <p class="tv-kicker">${reveal.maths ? "The answer" : "The spelling"}</p>
        ${reveal.maths && reveal.prompt ? `<p class="tv-lede">${escapeHtml(reveal.prompt)}</p>` : ""}
        ${tilesHtml(shown)}
        ${reveal.maths && reveal.working ? `<p class="tv-note">${escapeHtml(reveal.working)}</p>` : ""}
        ${!reveal.maths && reveal.accepted.length ? `<p class="tv-note">${escapeHtml(spellingLine(reveal.word, reveal.accepted))}</p>` : ""}
        ${!reveal.maths ? `<p class="tv-lede">${escapeHtml(reveal.sentence)}</p>` : ""}
        ${fastestHtml(reveal)}
        <p class="tv-do">${(() => {
          const left = secondsLeft(state.snapshot?.phaseEndsAt, serverNow());
          return left ? `Scores in ${left}.` : "Scores next.";
        })()}</p>
      </div>
      ${teamsHtml()}
      <ul class="tv-reveal-list">
        ${reveal.attempts.map((attempt) => `
          <li class="${attempt.correct ? "ok" : "miss"}">
            ${avatarHtml(attempt.playerId || playerId(attempt.nickname), attempt.correct ? "cheering" : "wincing", 56)}
            <span>${escapeHtml(attempt.nickname)}</span>
            <span>${attempt.correct ? `+${attempt.points}` : "0"}</span>
          </li>`).join("")}
      </ul>
      ${tvDoubleRevealHtml(reveal.attempts)}
    </section>
  `;
}

function boardHtml(): string {
  const rows = state.board ?? [];
  const cols = rows.length > 16 ? " cols-4" : rows.length > 12 ? " cols-3" : rows.length > 6 ? " cols-2" : "";
  const seconds = secondsLeft(state.nextAt ?? state.snapshot?.phaseEndsAt, serverNow());
  const maths = state.snapshot?.settings.game === "maths";
  return `
    <section class="tv-stage">
      <div class="tv-stage-head">
        <h1>Scores</h1>
        <div class="tv-seconds" data-count>${seconds}</div>
      </div>
      <p class="tv-do" data-count-label data-testid="tv-scores-countdown">${scoresCountdownLabel(maths || knowledgeGame(), state.upcomingFinal, seconds)}</p>
      ${state.upcomingFinal ? `<p class="tv-kicker">${maths || knowledgeGame() ? "Next question is the last one. Double points." : "Next word is the last one. Double points."}</p>` : ""}
      ${state.upcomingFinal ? `<p class="tv-note">Double It cannot be used on the last question.</p>` : tvDoubleItHtml()}
      ${teamsHtml()}
      <ol class="tv-board${cols}">
        ${rows.map((row, index) => `
          <li class="${row.rank !== row.previousRank ? "moved" : ""}" style="--rank:${sharedRank(rows, index)}">
            <span class="tv-rank">${sharedRank(rows, index)}</span>
            ${avatarHtml(row.playerId, row.rank === 1 ? "cheering" : "idle", 52)}
            <span class="tv-who">${escapeHtml(row.nickname)}</span>
            <span class="tv-score">${row.score}</span>
            <span class="tv-delta ${row.previousRank > 0 && row.rank < row.previousRank ? "up" : row.previousRank > 0 && row.rank > row.previousRank ? "down" : ""}">${row.previousRank > 0 && row.rank < row.previousRank ? `up ${row.previousRank - row.rank}` : row.previousRank > 0 && row.rank > row.previousRank ? `down ${row.rank - row.previousRank}` : ""}</span>
          </li>`).join("")}
      </ol>
    </section>
  `;
}

function confettiHtml(): string {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const colors = ["#ffc53d", "#e23d4a", "#3ddea8", "#fff8ee", "#5ec8ff"];
  const pieces: string[] = [];
  for (let i = 0; pieces.length < 36 && i < 80; i++) {
    const left = (i * 47 + 13) % 100;
    const top = 4 + ((i * 29 + 11) % 90);
    const overName = left > 22 && left < 78 && top > 2 && top < 38;
    if (overName) continue;
    const size = 10 + (i % 5) * 3;
    const spin = (i * 37) % 360;
    pieces.push(`<i style="left:${left}%;top:${top}%;width:${size}px;height:${size + 8}px;background:${colors[i % colors.length]};animation-delay:${((i * 13) % 18) / 10}s;animation-duration:${2.6 + (i % 5) * 0.35}s;transform:rotate(${spin}deg)"></i>`);
  }
  return `<div class="tv-confetti${reduced ? " still" : ""}" aria-hidden="true">${pieces.join("")}</div>`;
}

function finaleHtml(podium: NonNullable<typeof state.podium>): string {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const elapsed = Math.max(0, serverNow() - podium.finaleStartsAt);
  const span = Math.max(1, podium.finaleEndsAt - podium.finaleStartsAt);
  const step = reduced ? 1 : elapsed / span;
  const rows = podium.rows;
  if (noScore(rows)) {
    return `<section class="tv-stage tv-finale-stage" data-testid="tv-finale"><p class="tv-kicker">The scores are in</p><h1>No points this time. Play again?</h1></section>`;
  }
  const groups = placeGroups(rows);
  const third = groups[2];
  const second = groups[1];
  const winners = winnersOf(rows);
  const teamGame = winningTeams().length > 0;
  let body = `<p class="tv-kicker">The scores are in</p><h1>Drumroll</h1><p class="tv-do">Watch the podium.</p>`;
  if (!teamGame && third && step >= 0.18) body = `<p class="tv-kicker">Third</p>${third.map((row) => avatarHtml(row.playerId, "idle", 120)).join("")}<h1>${third.map((row) => escapeHtml(row.nickname)).join(" and ")}</h1><p class="tv-lede">${third[0]!.score} points</p>`;
  if (!teamGame && second && step >= 0.4) body = `<p class="tv-kicker">Second</p>${second.map((row) => avatarHtml(row.playerId, "cheering", 120)).join("")}<h1>${second.map((row) => escapeHtml(row.nickname)).join(" and ")}</h1><p class="tv-lede">${second[0]!.score} points</p>`;
  if (step >= 0.58 && step < 0.74) body = `<p class="tv-kicker">${teamGame ? "And the winning team" : "And the winner"}</p><h1>…</h1>`;
  if (step >= 0.74) {
    const teamWinners = winningTeams();
    const crowned = teamWinners.length ? players().filter((player) => teamWinners.some((team) => team.id === player.teamId)) : [];
    body = teamWinners.length
      ? `<div class="tv-spot" aria-hidden="true"></div>${confettiHtml()}<p class="tv-kicker">${teamWinners.length > 1 ? "Joint winning teams" : "We have a winning team!"}</p><div class="tv-team-winners">${crowned.map((player) => avatarHtml(player.id, "crowned", crowned.length > 6 ? 96 : crowned.length > 3 ? 140 : 200)).join("")}</div><h1 class="tv-winner" data-testid="tv-team-winner">${escapeHtml(teamHeadline(teamsNow()))}</h1><p class="tv-lede">${escapeHtml(crowned.map((player) => player.nickname).join(", "))}</p>`
      : `<div class="tv-spot" aria-hidden="true"></div>${confettiHtml()}<p class="tv-kicker">${winners.length > 1 ? "Joint winners" : "We have a winner!"}</p>${winners.map((row) => avatarHtml(row.playerId, "crowned", 260)).join("")}<h1 class="tv-winner">${winnerLabel(rows)}</h1>`;
  }
  return `<section class="tv-stage tv-finale-stage" data-testid="tv-finale">${body}</section>`;
}

function podiumHtml(): string {
  const podium = state.podium;
  if (!podium) return `<p class="tv-lede">Counting the scores…</p>`;
  if (noScore(podium.rows)) {
    return `<section class="tv-stage tv-podium-stage tv-no-score"><h1>No points this time. Play again?</h1></section>`;
  }
  if (serverNow() < podium.finaleEndsAt) return finaleHtml(podium);
  const groups = placeGroups(podium.rows);
  return `
    <section class="tv-stage tv-podium-stage">
      <div class="tv-spot" aria-hidden="true"></div>
      ${confettiHtml()}
      <p class="tv-kicker">${winningTeams().length ? "We have a winning team!" : "We have a winner!"}</p>
      <h1 data-testid="tv-result">${winningTeams().length ? escapeHtml(teamHeadline(teamsNow())) : winnerLabel(podium.rows)}</h1>
      <div class="tv-podium">
        ${placeHtml(groups[1], "Second", "second")}
        ${placeHtml(groups[0], "First", "first")}
        ${placeHtml(groups[2], "Third", "third")}
      </div>
      ${teamsHtml()}
      <div class="tv-awards">
        ${podium.awards.filter((award) => award.detail.trim() && award.nickname.trim()).map((award) => `<article><strong>${escapeHtml(award.title)}</strong><span>${escapeHtml(award.nickname)} · ${escapeHtml(award.detail)}</span></article>`).join("")}
      </div>
      ${tvForfeitHtml(podium.forfeit)}
      ${podium.game === "knowledge" && podium.knowledge?.length ? `<ul class="tv-reveal-list">${podium.knowledge.map((item) => `<li><span>${escapeHtml(item.question)}</span><span>${escapeHtml(item.answer)}</span></li>`).join("")}</ul>` : ""}
    </section>
  `;
}

function placeHtml(group: LeaderboardRow[] | undefined, label: string, step: string): string {
  if (!group?.length) return `<div class="tv-place ${step}"><div class="tv-step" aria-hidden="true"></div></div>`;
  const first = step === "first";
  const names = group.map((row) => escapeHtml(row.nickname)).join(" and ");
  return `<div class="tv-place ${step}">${group.map((row) => avatarHtml(row.playerId, first ? "crowned" : "cheering", first ? 220 : 150)).join("")}<div class="tv-kicker">${label}</div><div class="tv-who">${names}</div><div class="tv-pts">${group[0]!.score} points</div><div class="tv-step" aria-hidden="true"></div></div>`;
}

async function drawQr(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>("#tv-qr");
  const slot = canvas?.parentElement;
  if (!canvas || !slot || !state.snapshot?.code) return;
  const box = slot.getBoundingClientRect();
  const pad = Number.parseFloat(getComputedStyle(canvas).paddingLeft) * 2;
  const size = Math.max(96, Math.floor(Math.min(box.width, box.height) - pad));
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  await QRCode.toCanvas(canvas, joinUrl(state.snapshot.code), {
    width: size,
    margin: 2,
    color: { dark: "#1b1612", light: "#f6efe2" },
  });
}

function bind(): void {
  document.querySelector("#tv-code")?.addEventListener("keydown", (event) => {
    const key = (event as KeyboardEvent).key;
    const input = event.currentTarget as HTMLInputElement;
    if (key !== "ArrowUp" && key !== "ArrowDown" && key !== "ArrowLeft" && key !== "ArrowRight") return;
    event.preventDefault();
    const letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    const chars = (input.value.toUpperCase() + "AAAAA").slice(0, 5).split("");
    const index = Math.max(0, Math.min(4, input.selectionStart ?? state.codeSlot));
    state.codeSlot = index;
    if (key === "ArrowLeft") state.codeSlot = Math.max(0, index - 1);
    if (key === "ArrowRight") state.codeSlot = Math.min(4, index + 1);
    if (key === "ArrowUp" || key === "ArrowDown") {
      const at = Math.max(0, letters.indexOf(chars[index] ?? "A"));
      const next = letters[(at + (key === "ArrowUp" ? 1 : letters.length - 1)) % letters.length]!;
      chars[index] = next;
      input.value = chars.join("");
      state.typedCode = input.value;
    }
    input.setSelectionRange(state.codeSlot, state.codeSlot);
    paintCodeSlots(input.value);
  });
  document.querySelector("#tv-code")?.addEventListener("input", (event) => {
    const input = event.currentTarget as HTMLInputElement;
    input.value = input.value.toUpperCase();
    state.typedCode = input.value;
    state.codeSlot = Math.max(0, Math.min(4, input.value.length));
    paintCodeSlots(input.value);
  });
  document.querySelector("#tv-code-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const input = document.querySelector<HTMLInputElement>("#tv-code");
    const code = (input?.value ?? "").trim().toUpperCase();
    if (!code) return;
    watch(code);
  });
  document.querySelector("#tv-sound")?.addEventListener("click", async () => {
    await unlockAudio();
    state.soundOn = isUnlocked();
    state.hearFailed = false;
    render();
    if (state.round?.speak) void beginRoundAudio(state.round);
  });
  document.querySelector("#tv-hear")?.addEventListener("click", async () => {
    await unlockAudio();
    state.soundOn = isUnlocked();
    if (state.round) void playSequence(state.round, ++playToken);
  });
}

window.setInterval(() => {
  if (state.snapshot) {
    const ends = state.snapshot.phase === "leaderboard" ? (state.nextAt ?? state.snapshot.phaseEndsAt ?? null) : (state.snapshot.phaseEndsAt ?? null);
    paintStatusClock(serverNow(), ends, 6000, (seconds) => scoresCountdownLabel(questionGame(), state.upcomingFinal, seconds));
  }
  if (state.snapshot?.phase === "countdown") {
    const node = document.querySelector("[data-testid=tv-countdown]");
    if (node) {
      const ends = state.snapshot.countdownEndsAt ?? serverNow();
      const left = Math.max(0, Math.ceil((ends - serverNow()) / 1000));
      node.textContent = left ? String(left) : "Go";
    }
  }
  if (state.snapshot?.phase === "answer" && state.round) {
    const timer = document.querySelector<HTMLElement>(".tv-timer > i");
    const seconds = document.querySelector("[data-testid=tv-timer]");
    const left = Math.max(0, state.round.answerClosesAt - serverNow());
    const total = Math.max(1, state.round.answerClosesAt - state.round.answerOpensAt);
    if (timer) timer.style.transform = `scaleX(${left / total})`;
    if (seconds) seconds.textContent = String(Math.ceil(left / 1000));
    if (left <= 0 && !state.sawTimeUp) {
      state.sawTimeUp = true;
      render();
    }
  }
  if (state.podium && serverNow() < state.podium.finaleEndsAt) {
    const beat = Math.floor((serverNow() - state.podium.finaleStartsAt) / 280);
    if (beat !== state.finaleBeat) {
      state.finaleBeat = beat;
      const span = Math.max(1, state.podium.finaleEndsAt - state.podium.finaleStartsAt);
      const step = (serverNow() - state.podium.finaleStartsAt) / span;
      if (state.soundOn && step < 0.18) tone("drum");
      if (state.soundOn && step >= 0.74 && beat % 4 === 0) tone("win");
      // Redraw only when a place is revealed, so the confetti can fall.
      const stage = [0.18, 0.4, 0.58, 0.74].filter((mark) => step >= mark).length;
      if (stage !== state.finaleStage || !document.querySelector("[data-testid=tv-finale]")) {
        state.finaleStage = stage;
        render();
      }
    }
  } else if (state.podium && document.querySelector("[data-testid=tv-finale]")) {
    render();
  }
  void speechIsPlaying;
}, 200);

function tvDoubleItHtml(): string {
  const armed = players().filter((player) => player.doubleItArmed && !player.waiting);
  if (!armed.length) return "";
  const names = armed.map((player) => player.nickname).join(", ");
  return `<p class="tv-note" data-testid="tv-double-it">${escapeHtml(names)} ${armed.length === 1 ? "has" : "have"} Double It on.</p>`;
}

function tvDoubleRevealHtml(attempts: RevealAttempt[]): string {
  const played = attempts.filter((attempt) => attempt.doubled);
  if (!played.length) return "";
  return `<ul class="tv-double-reveal" data-testid="tv-double-it-reveal">${played.map((attempt) => `<li>${escapeHtml(attempt.nickname)} ${attempt.doublePaid ? "played Double It and it paid off." : "played Double It. The card is spent."}</li>`).join("")}</ul>`;
}

function tvForfeitHtml(forfeit: { text: string; names: string[]; teamName?: string } | null | undefined): string {
  if (!forfeit?.text.trim() || !forfeit.names.length) return "";
  const who = forfeit.teamName ? `${forfeit.teamName} (${forfeit.names.join(", ")})` : forfeit.names.join(", ");
  return `<section class="tv-forfeit" data-testid="tv-forfeit"><p class="tv-kicker">Forfeit</p><p>${escapeHtml(who)}, last place.</p><p><strong>${escapeHtml(forfeit.text)}</strong></p></section>`;
}

const startCode = codeFromLocation();
if (startCode) {
  watchingCode = startCode;
  state.typedCode = startCode;
  state.gate = "watch";
}
if (inReceiver()) {
  state.soundOn = false;
  void unlockAudio();
  state.soundOn = isUnlocked();
}
render();
connect();
