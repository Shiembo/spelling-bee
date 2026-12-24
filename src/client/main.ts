import "./styles.css";
import QRCode from "qrcode";
import { CATEGORIES, DEFAULT_ROUNDS, DIFFICULTIES, type CategoryId, type Difficulty } from "../shared/constants";
import { markAttempt, spellingLine } from "../shared/matching";
import { REACTIONS, type Award, type LeaderboardRow, type LobbySnapshot, type RevealAttempt, type ServerMessage, type TeamStanding } from "../shared/protocol";
import { resultHeadline, teamHeadline } from "../shared/headline";
import { hintHtml } from "./hints-view";
import { teamLobbyHtml, teamStandingsHtml } from "./teams-view";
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
}

const app = document.querySelector<HTMLDivElement>("#app")!;
const state = {
  screen: "home" as Screen,
  nickname: localStorage.getItem("hearthbee.nickname") ?? "",
  difficulty: "medium" as Difficulty,
  category: "all" as CategoryId,
  game: "spelling" as GameId,
  topic: "bodmas" as MathsTopic,
  rounds: DEFAULT_ROUNDS,
  joinCode: "",
  error: "",
  notice: "",
  snapshot: null as LobbySnapshot | null,
  seatToken: "",
  playerId: "",
  code: "",
  round: null as RoundView | null,
  reveal: null as null | { word: string; sentence: string; accepted: string[]; attempts: RevealAttempt[]; you: RevealAttempt | null; prompt?: string; answer?: number; working?: string; fastest?: { nickname: string; elapsedMs: number }[]; game?: GameId },
  board: null as LeaderboardRow[] | null,
  podium: null as null | { rows: LeaderboardRow[]; teams: TeamStanding[]; awards: Award[]; words: { word: string; sentence: string; accepted: string[] }[]; finaleStartsAt: number; finaleEndsAt: number; questions?: { prompt: string; answer: number; working: string }[]; game?: GameId },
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
  lastPhase: "",
  optionsOpen: false,
  upcomingFinal: false,
  connecting: false,
  pendingAction: null as null | { type: "create"; nickname: string; difficulty: Difficulty; category: CategoryId; rounds: number; game?: GameId; topic?: MathsTopic } | { type: "join"; code: string; nickname: string },
};

let socket: WebSocket | null = null;
let reconnectTimer = 0;
let connectWatch = 0;
let playToken = 0;

function serverNow(): number {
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
      send({ type: "join", code: saved.code, nickname: saved.nickname, seatToken: saved.token });
    } else if (linkCode && state.screen === "home") {
      state.joinCode = linkCode;
      state.screen = "join";
    }
    render();
    ping();
  });
  socket.addEventListener("message", (event) => onMessage(JSON.parse(String(event.data)) as ServerMessage));
  socket.addEventListener("close", () => {
    socket = null;
    window.clearTimeout(reconnectTimer);
    reconnectTimer = window.setTimeout(connect, 700);
    if (state.snapshot) {
      state.notice = "Reconnecting…";
      render();
    }
  });
}

function ping(): void {
  if (socket?.readyState === 1) send({ type: "ping", t: Date.now() });
  window.setTimeout(ping, 4000);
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
    return JSON.parse(localStorage.getItem("hearthbee.seat") || "null");
  } catch {
    return null;
  }
}

function saveSeat(): void {
  if (!state.code || !state.seatToken) return;
  localStorage.setItem("hearthbee.seat", JSON.stringify({ code: state.code, token: state.seatToken, nickname: state.nickname }));
  localStorage.setItem("hearthbee.nickname", state.nickname);
}

function clearSeat(): void {
  localStorage.removeItem("hearthbee.seat");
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
  if (message.type === "joined") {
    state.seatToken = message.seatToken;
    state.playerId = message.playerId;
    state.code = message.code;
    state.screen = "room";
    state.error = "";
    state.connecting = false;
    state.pendingAction = null;
    saveSeat();
    history.replaceState(null, "", `/j/${message.code}`);
    render();
    return;
  }
  if (message.type === "state") {
    state.snapshot = message.snapshot;
    state.teams = message.snapshot.teams ?? [];
    state.clockOffset = message.snapshot.serverNow - Date.now();
    state.game = message.snapshot.settings.game ?? "spelling";
    state.topic = message.snapshot.settings.topic ?? "bodmas";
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
    if (message.snapshot.phase === "countdown" && state.lastPhase !== "countdown") tone("countdown");
    state.lastPhase = message.snapshot.phase;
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
    }
    state.notice = message.waiting ? "You will play from the next word." : "";
    render();
    if ((!sameRound || becameSpeaker) && message.game !== "maths") void beginRoundAudio(message);
    return;
  }
  if (message.type === "submitted") {
    if (!state.submittedNames.includes(message.nickname)) state.submittedNames.push(message.nickname);
    render();
    return;
  }
  if (message.type === "reveal") {
    stopSpeech();
    state.reveal = message;
    state.board = null;
    if (message.you?.correct) {
      tone(message.you.streak >= 2 ? "streak" : "good");
      haptic(20);
    } else {
      tone("bad");
      haptic([20, 40, 20]);
    }
    render();
    return;
  }
  if (message.type === "leaderboard") {
    state.board = message.rows;
    state.teams = message.teams ?? [];
    state.reveal = null;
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
    <div class="shell">
      <header class="top">
        <div class="wordmark">Hearthbee</div>
        <div class="top-actions">
          <button class="quiet" id="mute" type="button">${effectsAreMuted() ? "Effects muted" : "Mute effects"}</button>
          ${snap ? `<button class="quiet" id="leave" type="button">Leave</button>` : ""}
        </div>
      </header>
      <main id="main">${screenHtml()}</main>
      <div class="floaters">${state.reactions.map((item) => `<div>${escapeHtml(item)}</div>`).join("")}</div>
    </div>
  `;
  document.body.classList.toggle("finale-on", Boolean(state.podium && serverNow() < state.podium.finaleEndsAt));
  document.body.classList.toggle("in-lobby", snap?.phase === "lobby");
  document.body.classList.toggle("in-round", Boolean(state.round && (snap?.phase === "listen" || snap?.phase === "answer")));
  bind();
  const answer = document.querySelector<HTMLInputElement>("#answer");
  if (answer && previousAnswer) answer.value = previousAnswer;
  if (focusId) {
    const focused = document.querySelector<HTMLElement>(`#${CSS.escape(focusId)}`);
    focused?.focus();
    if (focused instanceof HTMLInputElement && selectionStart != null && selectionEnd != null) {
      focused.setSelectionRange(selectionStart, selectionEnd);
    }
  }
  if (snap?.phase === "lobby") void drawQr();
  fitDock();
}

function screenHtml(): string {
  if (state.screen === "home") return homeHtml();
  if (state.screen === "create") return createHtml();
  if (state.screen === "join") return joinHtml();
  return roomHtml();
}

function homeHtml(): string {
  return `
    <section class="home">
      <div>
        <p class="kicker">Living-room spelling</p>
        <h1>A spelling night.</h1>
        <p class="lede">One person opens a room. Everyone else joins with the code. No account.</p>
        ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ""}
      </div>
      <div class="stack home-actions">
        <button class="choice" id="go-create" type="button"><strong>Create a game</strong><span>Pick the level and open a room</span></button>
        <button class="choice" id="go-join" type="button"><strong>Join with a code</strong><span>Use the code or the link you were sent</span></button>
        <a class="tv-launch" href="/tv">Show a room on a TV</a>
      </div>
    </section>
  `;
}

function createHtml(): string {
  return `
    <h2>Create a game</h2>
    <label class="field"><span>Your nickname</span><input id="nickname" type="text" maxlength="16" value="${escapeHtml(state.nickname)}" autocomplete="nickname" /></label>
    ${gamePickerHtml(state.game)}
    <label class="field"><span>Difficulty</span></label>
    <div class="segment" id="difficulty">
      ${DIFFICULTIES.map((item) => `<button type="button" data-difficulty="${item.id}" aria-pressed="${state.difficulty === item.id}">${item.label}</button>`).join("")}
    </div>
    <p class="note">${escapeHtml(mathsCreateHint(state.game, state.difficulty))}</p>
    ${state.game === "maths" ? mathsTopicHtml(state.topic) : `<label class="field"><span>Category</span>
      <select id="category">${CATEGORIES.map((item) => `<option value="${item.id}" ${state.category === item.id ? "selected" : ""}>${item.label}</option>`).join("")}</select>
    </label>`}
    <label class="field"><span>Rounds</span></label>
    <div class="segment" id="rounds">
      ${[3, 5, 8, 10, 12].map((count) => `<button type="button" data-rounds="${count}" aria-pressed="${state.rounds === count}">${count}</button>`).join("")}
    </div>
    ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ""}
    <div class="stack">
      <button class="primary" id="create" type="button" ${state.connecting ? "disabled" : ""}>${state.connecting ? "Connecting…" : "Open the room"}</button>
      ${state.pendingAction && !state.connecting ? `<button class="secondary" id="retry-connect" type="button">Try again</button>` : ""}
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

function roomHtml(): string {
  const snap = state.snapshot;
  if (!snap) return `<p class="lede">Finding the room…</p>`;
  if (state.podium || snap.phase === "podium") return podiumHtml();
  if (state.board || snap.phase === "leaderboard") return boardHtml();
  if (state.reveal || snap.phase === "reveal") return revealHtml();
  if (state.round && (snap.phase === "listen" || snap.phase === "answer" || snap.phase === "countdown")) return roundHtml();
  if (snap.phase === "countdown") return `<h2>Starting</h2><p class="lede">${isMathsSettings(snap.settings) ? "Get ready." : "Get ready to listen."}</p>`;
  return lobbyHtml();
}

function lobbyHtml(): string {
  const snap = state.snapshot!;
  const link = `${location.origin}/j/${snap.code}`;
  const me = you();
  return `
    <div class="lobby">
      <section class="lobby-code">
        <p class="note">Room code</p>
        <div class="code" data-testid="room-code">${escapeHtml(snap.code)}</div>
        <p class="lede join-link">${escapeHtml(link)}</p>
        <div class="row-actions">
          <button type="button" id="copy">Copy link</button>
          <button type="button" id="share">Share</button>
          ${me?.host ? `<a class="tv-launch" id="open-tv" href="/tv/${escapeHtml(snap.code)}" target="_blank" rel="noreferrer">Open TV screen</a>` : ""}
        </div>
        <canvas class="qr" id="qr" width="148" height="148" aria-label="QR code for the join link"></canvas>
        <p class="note">${escapeHtml(labelFor(snap))}</p>
        ${isMathsSettings(snap.settings) ? "" : `<p class="note">British spelling is used. American spellings count too.</p>`}
        <div class="row-actions">
          <button type="button" id="test-sound">Test sound</button>
        </div>
        ${state.playing ? `<p class="listen-state" data-testid="playing">Playing...</p>` : ""}
        ${state.hearFailed ? `<p class="error">Turn up the volume and turn off silent mode, or open the link in Safari or Chrome.</p>` : ""}
        ${isMathsSettings(snap.settings) ? "" : speakerNote(snap)}
        ${me?.host ? gameSwitchHtml(snap) : ""}
        ${me?.host && !isMathsSettings(snap.settings) ? speakerControls(snap) : ""}
        ${teamLobbyHtml(snap, Boolean(me?.host))}
      </section>
      <section class="lobby-people">
        <h2>In the room</h2>
        <ul class="players">
          ${snap.players.map((player) => `
            <li class="${player.ready ? "is-ready" : ""}">
              <span class="who-chip"><i aria-hidden="true">${escapeHtml(player.nickname.slice(0, 1).toUpperCase())}</i>${escapeHtml(player.nickname)}${player.host ? " · host" : ""}${player.id === state.playerId ? " · you" : ""}</span>
              <span class="meta">${snap.settings.teamMode && player.teamId ? `${escapeHtml(snap.teams.find((team) => team.id === player.teamId)?.name ?? "")} · ` : ""}${player.connected ? (player.ready ? "Ready" : "Not ready") : "Away"}</span>
            </li>`).join("")}
        </ul>
        ${state.notice ? `<p class="notice">${escapeHtml(state.notice)}</p>` : ""}
        ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ""}
        ${reactionBar()}
      </section>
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
  const category = CATEGORIES.find((item) => item.id === snap.settings.category)?.label ?? snap.settings.category;
  return `${snap.settings.difficulty} · ${category} · ${snap.settings.rounds} rounds`;
}

function gameSwitchHtml(snap: LobbySnapshot): string {
  return `<div class="game-switch">${gamePickerHtml(snap.settings.game ?? "spelling", "game-lobby")}${isMathsSettings(snap.settings) ? mathsTopicHtml(snap.settings.topic ?? "bodmas") : ""}</div>`;
}

function mathsNow(): boolean {
  return isMathsSettings(state.snapshot?.settings) || state.round?.game === "maths" || state.reveal?.game === "maths" || state.podium?.game === "maths";
}

function roundHtml(): string {
  const round = state.round!;
  const snap = state.snapshot!;
  const me = you();
  const open = snap.phase === "answer";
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
      width,
      submittedNames: state.submittedNames,
      notice: state.notice,
      error: state.error,
    });
  }
  const left = Math.max(0, round.answerClosesAt - serverNow());
  const total = Math.max(1, round.answerClosesAt - round.answerOpensAt);
  const width = open ? Math.max(0, Math.min(100, (left / total) * 100)) : 100;
  return `
    <div class="round-head">
      <span>Round ${round.round} of ${round.total}${round.final ? " · double points" : ""}</span>
      <span>${escapeHtml(me?.nickname ?? "")} · ${escapeHtml(round.categoryLabel)}</span>
    </div>
    <div class="listen-stage">
      <h2>${round.waiting ? "Next word soon" : open ? "Spell the word" : "Listen"}</h2>
      ${round.final ? `<p class="note" data-testid="double-points">Last word. Double points.</p>` : ""}
      <p class="lede">${round.waiting ? "You joined during a round. You can play from the next one." : round.speak ? "The word, then a sentence, then the word again." : `Listen to ${round.speakerName ?? "the reader"}.`}</p>
      ${state.playing && round.speak ? `<p class="listen-state" data-testid="playing">Playing...</p>` : ""}
      ${state.hearFailed && round.speak ? `<button class="tap-hear" id="tap-hear" type="button">Tap to hear the word</button>` : ""}
      ${state.hearFailed && round.speak ? `<p class="error">Turn up the volume and turn off silent mode, or open the link in Safari or Chrome.</p>` : ""}
      ${round.speak ? `<div class="hear-row">
        <button type="button" data-hear="word">Replay word</button>
        <button type="button" data-hear="slow">Slower</button>
        <button type="button" data-hear="sentence">Replay sentence</button>
      </div>` : `<p class="listen-state" data-testid="listen-state">Listen to ${escapeHtml(round.speakerName ?? "the reader")}.</p>`}
      ${open ? `<div class="timer" aria-hidden="true"><i style="transform: scaleX(${width / 100})"></i></div>` : `<p class="note">The timer starts after the first reading.</p>`}
      <p class="submitted">${state.submittedNames.length ? `In: ${state.submittedNames.map(escapeHtml).join(", ")}` : "Nobody has sent a spelling yet."}</p>
      ${hintHtml({ available: !me?.hintUsed && !me?.submitted, hint: state.hint, waiting: round.waiting })}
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
          <button type="submit" ${me?.submitted || !open ? "disabled" : ""}>${me?.submitted ? "Sent" : "Submit"}</button>
        </form>
      </div>`}
  `;
}

function revealHtml(): string {
  const reveal = state.reveal;
  if (reveal && (reveal.game === "maths" || reveal.answer != null)) {
    return mathsRevealHtml({
      prompt: reveal.prompt ?? "",
      answer: reveal.answer ?? 0,
      working: reveal.working ?? "",
      fastest: reveal.fastest ?? [],
      you: reveal.you,
      attempts: reveal.attempts,
      reactions: reactionBar(),
    });
  }
  if (!reveal) return `<p class="lede">${mathsNow() ? "Marking the answers…" : "Marking the spellings…"}</p>`;
  const youAttempt = reveal.you;
  const marks = youAttempt ? markAttempt(youAttempt.attempt || "", reveal.word, reveal.accepted) : [];
  return `
    <p class="note">The spelling</p>
    <div class="reveal-word" data-testid="reveal-word">${escapeHtml(reveal.word)}</div>
    ${reveal.accepted.length ? `<p class="note" data-testid="also-spelling">${escapeHtml(spellingLine(reveal.word, reveal.accepted))}</p>` : ""}
    <p class="lede">${escapeHtml(reveal.sentence)}</p>
    <p class="note">Your attempt</p>
    <div class="attempt">${youAttempt?.attempt ? marks.map((mark) => `<span class="${mark.mark}">${escapeHtml(mark.char)}</span>`).join("") : "No answer"}</div>
    <p class="lede">${youAttempt?.correct ? `Correct. ${youAttempt.points} points.` : "Not this time. No points."}</p>
    <ul class="players">
      ${reveal.attempts.map((attempt) => `<li><span>${escapeHtml(attempt.nickname)}</span><span class="meta">${attempt.correct ? `+${attempt.points}` : "0"}</span></li>`).join("")}
    </ul>
    ${reactionBar()}
  `;
}

function boardHtml(): string {
  const rows = state.board ?? [];
  return `
    <h2>Scores</h2>
    ${teamStandingsHtml(state.teams)}
    ${state.upcomingFinal ? `<p class="note" data-testid="double-soon">${mathsNow() ? "Next question is the last one. Double points." : "Next word is the last one. Double points."}</p>` : ""}
    <ol class="board">
      ${rows.map((row) => `
        <li>
          <span>${row.rank}</span>
          <span>${escapeHtml(row.nickname)}</span>
          <span>${row.score}</span>
          <span class="${row.delta > 0 ? "up" : row.delta < 0 ? "down" : ""}">${row.delta > 0 ? `up ${row.delta}` : row.delta < 0 ? `down ${Math.abs(row.delta)}` : ""}</span>
        </li>`).join("")}
    </ol>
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

function finaleHtml(podium: NonNullable<typeof state.podium>): string {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const elapsed = Math.max(0, serverNow() - podium.finaleStartsAt);
  const span = Math.max(1, podium.finaleEndsAt - podium.finaleStartsAt);
  const step = reduced ? 1 : elapsed / span;
  const rows = podium.rows;
  const third = rows[2];
  const second = rows[1];
  const winners = winnersOf(rows);
  const me = you();
  let body = `<p class="note">The scores are in</p><h1>Drumroll</h1>`;
  if (rows.length >= 3 && step >= 0.18) body = `<p class="note">Third</p><h1>${escapeHtml(third!.nickname)}</h1><p class="lede">${third!.score} points</p>`;
  if (rows.length >= 2 && step >= 0.4) body = `<p class="note">Second</p><h1>${escapeHtml(second!.nickname)}</h1><p class="lede">${second!.score} points</p>`;
  if (step >= 0.58 && step < 0.74) body = `<p class="note">And the winner</p><h1>…</h1>`;
  if (step >= 0.74) {
    body = `<p class="note">${(podium.teams?.length ? podium.teams.filter((team) => team.score === podium.teams[0]?.score).length > 1 : winners.length > 1) ? "Joint winners" : "Winner"}</p><h1 class="winner-name">${escapeHtml(winnerLabel(rows, podium.teams ?? []))}</h1><div class="confetti" aria-hidden="true"></div>`;
  }
  return `
    <div class="finale" data-testid="finale">
      ${body}
      ${me?.host ? `<button class="quiet" id="skip-finale" type="button">Skip</button>` : ""}
    </div>
  `;
}

function podiumHtml(): string {
  const podium = state.podium;
  const snap = state.snapshot;
  if (!podium) return `<p class="lede">Counting the scores…</p>`;
  if (serverNow() < podium.finaleEndsAt) return finaleHtml(podium);
  const first = podium.rows[0];
  const second = podium.rows[1];
  const third = podium.rows[2];
  const me = you();
  return `
    <p class="note">The night is over</p>
    <h1 class="results-title">${escapeHtml(winnerLabel(podium.rows, podium.teams ?? []))}</h1>
    ${teamStandingsHtml(podium.teams)}
    <div class="podium">
      ${placeHtml(second, "Second")}
      ${placeHtml(first, "First", true)}
      ${placeHtml(third, "Third")}
    </div>
    <section class="awards">
      <h2>Awards</h2>
      ${podium.awards.length ? podium.awards.map((award) => `<article><strong>${escapeHtml(award.title)}</strong><div>${escapeHtml(award.nickname)} · ${escapeHtml(award.detail)}</div></article>`).join("") : `<p class="note">No extra awards this time.</p>`}
    </section>
    ${podium.game === "maths" ? mathsPodiumRecap(podium.questions ?? []) : `<section class="recap">
      <h2>The words</h2>
      <ul class="players">${podium.words.map((item) => `<li><span>${escapeHtml(spellingLine(item.word, item.accepted ?? []))}</span><span class="meta">${escapeHtml(item.sentence)}</span></li>`).join("")}</ul>
    </section>`}
    ${reactionBar()}
    ${me?.host ? `
      <div class="stack">
        <button class="primary" id="again" type="button">Play again</button>
      </div>
      ${isMathsSettings(snap?.settings) ? mathsPlayAgainHtml(snap, snap?.settings.difficulty ?? state.difficulty, snap?.settings.topic ?? state.topic) : `
      <label class="field"><span>Difficulty</span></label>
      <div class="segment" id="difficulty">
        ${DIFFICULTIES.map((item) => `<button type="button" data-difficulty="${item.id}" aria-pressed="${snap?.settings.difficulty === item.id}">${item.label}</button>`).join("")}
      </div>
      <label class="field"><span>Category</span>
        <select id="category">${CATEGORIES.map((item) => `<option value="${item.id}" ${snap?.settings.category === item.id ? "selected" : ""}>${item.label}</option>`).join("")}</select>
      </label>
      ${gamePickerHtml(snap?.settings.game ?? "spelling", "game-again")}`}
    ` : `<p class="note">The host can start another game with this room.</p>`}
  `;
}

function placeHtml(row: LeaderboardRow | undefined, label: string, first = false): string {
  if (!row) return `<div class="place"><div class="note">${label}</div><div class="who">—</div></div>`;
  return `<div class="place ${first ? "first" : ""}"><div class="note">${label}</div><div class="who">${escapeHtml(row.nickname)}</div><div class="pts">${row.score} points</div></div>`;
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
  document.querySelector("#leave")?.addEventListener("click", () => {
    send({ type: "leave" });
    clearSeat();
    state.snapshot = null;
    state.screen = "home";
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
  document.querySelector("#topic")?.addEventListener("change", (event) => {
    state.topic = (event.target as HTMLSelectElement).value as MathsTopic;
    if (state.snapshot?.players.find((player) => player.id === state.playerId)?.host) sendSettings();
  });
  document.querySelectorAll<HTMLButtonElement>("[data-game]").forEach((button) => {
    button.addEventListener("click", () => {
      state.game = button.dataset.game === "maths" ? "maths" : "spelling";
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
    send({ type: "create", nickname: state.nickname, difficulty: state.difficulty, category: state.category, rounds: state.rounds, game: state.game, topic: state.topic });
  });
  document.querySelector("#join")?.addEventListener("click", () => {
    void unlockAudio();
    send({ type: "join", code: state.joinCode, nickname: state.nickname });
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
  document.querySelector("#start")?.addEventListener("click", () => send({ type: "start" }));
  document.querySelector("#copy")?.addEventListener("click", async () => {
    await navigator.clipboard.writeText(`${location.origin}/j/${state.code}`);
    state.notice = "Link copied.";
    render();
  });
  document.querySelector("#share")?.addEventListener("click", async () => {
    const url = `${location.origin}/j/${state.code}`;
    if (navigator.share) await navigator.share({ title: "Hearthbee", text: `Join my spelling game. Code ${state.code}`, url });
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
  if (answer && state.snapshot?.phase === "answer" && !you()?.submitted && !answer.value && !mathsNow()) answer.focus();
}

function submitCurrentAnswer(): void {
  const input = document.querySelector<HTMLInputElement>("#answer");
  if (!input) return;
  send({ type: "submit", text: input.value });
  tone("submit");
  haptic(12);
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
  });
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
  if (!state.round?.speak || state.round.waiting || state.round.game === "maths") return;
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
  if (state.snapshot?.phase === "answer" || state.snapshot?.phase === "listen") {
    const timer = document.querySelector<HTMLElement>(".timer > i");
    const round = state.round;
    if (timer && round && state.snapshot.phase === "answer") {
      const left = Math.max(0, round.answerClosesAt - serverNow());
      const total = Math.max(1, round.answerClosesAt - round.answerOpensAt);
      timer.style.transform = `scaleX(${left / total})`;
      const second = Math.ceil(left / 1000);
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
      render();
    }
  } else if (state.podium && document.querySelector("[data-testid=finale]")) {
    render();
  }
}, 200);

if (codeFromLocation()) {
  state.joinCode = codeFromLocation();
  state.screen = "join";
}

render();
connect();
void isUnlocked;
