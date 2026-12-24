import "./styles.css";
import QRCode from "qrcode";
import { CATEGORIES, DEFAULT_ROUNDS, DIFFICULTIES, type CategoryId, type Difficulty } from "../shared/constants";
import { markAttempt, spellingLine } from "../shared/matching";
import type { Award, LeaderboardRow, LobbySnapshot, RevealAttempt, ServerMessage } from "../shared/protocol";
import {
  effectsAreMuted,
  haptic,
  isUnlocked,
  playClip,
  preload,
  setEffectsMuted,
  stopSpeech,
  tone,
  unlockAudio,
} from "./audio";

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
}

const app = document.querySelector<HTMLDivElement>("#app")!;
const state = {
  screen: "home" as Screen,
  nickname: localStorage.getItem("hearthbee.nickname") ?? "",
  difficulty: "medium" as Difficulty,
  category: "all" as CategoryId,
  rounds: DEFAULT_ROUNDS,
  joinCode: "",
  error: "",
  notice: "",
  snapshot: null as LobbySnapshot | null,
  seatToken: "",
  playerId: "",
  code: "",
  round: null as RoundView | null,
  reveal: null as null | { word: string; sentence: string; accepted: string[]; attempts: RevealAttempt[]; you: RevealAttempt | null },
  board: null as LeaderboardRow[] | null,
  podium: null as null | { rows: LeaderboardRow[]; awards: Award[]; words: { word: string; sentence: string; accepted: string[] }[] },
  submittedNames: [] as string[],
  clockOffset: 0,
  hearFailed: false,
  playing: false,
  reactions: [] as string[],
};

let socket: WebSocket | null = null;
let reconnectTimer = 0;
let playToken = 0;

function serverNow(): number {
  return Date.now() + state.clockOffset;
}

function connect(): void {
  const proto = location.protocol === "https:" ? "wss" : "ws";
  socket = new WebSocket(`${proto}://${location.host}/ws`);
  socket.addEventListener("open", () => {
    state.error = "";
    const saved = readSeat();
    const linkCode = codeFromLocation();
    if (saved && (!linkCode || linkCode === saved.code)) {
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
  if (socket?.readyState === WebSocket.OPEN) send({ type: "ping", t: Date.now() });
  window.setTimeout(ping, 4000);
}

function send(message: object): void {
  if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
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
    saveSeat();
    history.replaceState(null, "", `/j/${message.code}`);
    render();
    return;
  }
  if (message.type === "state") {
    state.snapshot = message.snapshot;
    state.clockOffset = message.snapshot.serverNow - Date.now();
    if (message.snapshot.phase === "lobby" || message.snapshot.phase === "countdown") {
      state.round = null;
      state.reveal = null;
      state.board = null;
      if (message.snapshot.phase === "lobby") state.podium = null;
    }
    render();
    return;
  }
  if (message.type === "round") {
    state.round = message;
    state.reveal = null;
    state.board = null;
    state.podium = null;
    state.submittedNames = [];
    state.hearFailed = false;
    state.notice = message.waiting ? "You will play from the next word." : "";
    render();
    void beginRoundAudio(message);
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
      tone("good");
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
    state.reveal = null;
    render();
    return;
  }
  if (message.type === "podium") {
    state.podium = message;
    state.board = null;
    state.round = null;
    tone("win");
    haptic([30, 40, 30, 40, 60]);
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
  const wait = round.playAt - serverNow();
  if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  if (token !== playToken) return;
  await playSequence(round, token);
}

async function playSequence(round: RoundView, token: number): Promise<void> {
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

function you() {
  return state.snapshot?.players.find((player) => player.id === state.playerId) ?? null;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

function render(): void {
  const snap = state.snapshot;
  const previous = document.querySelector<HTMLInputElement>("#answer")?.value ?? "";
  const hadFocus = document.activeElement?.id === "answer";
  app.innerHTML = `
    <div class="shell">
      <header class="top">
        <div class="wordmark">Hearthbee</div>
        <div class="top-actions">
          <button class="quiet" id="mute" type="button">${effectsAreMuted() ? "Effects off" : "Effects on"}</button>
          ${snap ? `<button class="quiet" id="leave" type="button">Leave</button>` : ""}
        </div>
      </header>
      <main id="main">${screenHtml()}</main>
      <div class="floaters">${state.reactions.map((item) => `<div>${escapeHtml(item)}</div>`).join("")}</div>
    </div>
  `;
  bind();
  const answer = document.querySelector<HTMLInputElement>("#answer");
  if (answer && previous) answer.value = previous;
  if (answer && hadFocus) answer.focus();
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
    <h1>A spelling night.</h1>
    <p class="lede">One person opens a room. Everyone else joins with the code. No account.</p>
    ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ""}
    <div class="stack">
      <button class="choice" id="go-create" type="button"><strong>Create a game</strong><span>Pick the level and open a room</span></button>
      <button class="choice" id="go-join" type="button"><strong>Join with a code</strong><span>Use the code or the link you were sent</span></button>
    </div>
  `;
}

function createHtml(): string {
  return `
    <h2>Create a game</h2>
    <label class="field"><span>Your nickname</span><input id="nickname" type="text" maxlength="16" value="${escapeHtml(state.nickname)}" autocomplete="nickname" /></label>
    <label class="field"><span>Difficulty</span></label>
    <div class="segment" id="difficulty">
      ${DIFFICULTIES.map((item) => `<button type="button" data-difficulty="${item.id}" aria-pressed="${state.difficulty === item.id}">${item.label}</button>`).join("")}
    </div>
    <p class="note">${escapeHtml(DIFFICULTIES.find((item) => item.id === state.difficulty)?.hint ?? "")}</p>
    <label class="field"><span>Category</span>
      <select id="category">${CATEGORIES.map((item) => `<option value="${item.id}" ${state.category === item.id ? "selected" : ""}>${item.label}</option>`).join("")}</select>
    </label>
    <label class="field"><span>Rounds</span></label>
    <div class="segment" id="rounds">
      ${[3, 5, 8, 10, 12].map((count) => `<button type="button" data-rounds="${count}" aria-pressed="${state.rounds === count}">${count}</button>`).join("")}
    </div>
    ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ""}
    <div class="stack">
      <button class="primary" id="create" type="button">Open the room</button>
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
      <button class="primary" id="join" type="button">Join</button>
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
  if (snap.phase === "countdown") return `<h2>Starting</h2><p class="lede">Get ready to listen.</p>`;
  return lobbyHtml();
}

function lobbyHtml(): string {
  const snap = state.snapshot!;
  const link = `${location.origin}/j/${snap.code}`;
  const me = you();
  return `
    <div class="lobby">
      <section>
        <p class="note">Room code</p>
        <div class="code" data-testid="room-code">${escapeHtml(snap.code)}</div>
        <p class="lede">${escapeHtml(link)}</p>
        <div class="row-actions">
          <button type="button" id="copy">Copy link</button>
          <button type="button" id="share">Share</button>
        </div>
        <canvas class="qr" id="qr" width="148" height="148" aria-label="QR code for the join link"></canvas>
        <p class="note">${escapeHtml(labelFor(snap))}</p>
        <p class="note">British spelling is used. American spellings count too.</p>
      </section>
      <section>
        <h2>In the room</h2>
        <ul class="players">
          ${snap.players.map((player) => `
            <li>
              <span>${escapeHtml(player.nickname)}${player.host ? " · host" : ""}${player.id === state.playerId ? " · you" : ""}</span>
              <span class="meta">${player.connected ? (player.ready ? "Ready" : "Not ready") : "Away"}</span>
            </li>`).join("")}
        </ul>
        ${state.notice ? `<p class="notice">${escapeHtml(state.notice)}</p>` : ""}
        ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ""}
        <div class="stack">
          <button class="primary" id="ready" type="button">${me?.ready ? "Ready" : "Tap when you are ready"}</button>
          ${me?.host ? `<button class="secondary" id="start" type="button">Start without waiting</button>` : ""}
        </div>
      </section>
    </div>
  `;
}

function labelFor(snap: LobbySnapshot): string {
  const category = CATEGORIES.find((item) => item.id === snap.settings.category)?.label ?? snap.settings.category;
  return `${snap.settings.difficulty} · ${category} · ${snap.settings.rounds} rounds`;
}

function roundHtml(): string {
  const round = state.round!;
  const snap = state.snapshot!;
  const me = you();
  const open = snap.phase === "answer";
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
      <p class="lede">${round.waiting ? "You joined during a round. You can play from the next one." : "The word, then a sentence, then the word again."}</p>
      ${state.hearFailed ? `<button class="tap-hear" id="tap-hear" type="button">Tap to hear the word</button>` : ""}
      <div class="hear-row">
        <button type="button" data-hear="word">Replay word</button>
        <button type="button" data-hear="slow">Slower</button>
        <button type="button" data-hear="sentence">Replay sentence</button>
      </div>
      ${open ? `<div class="timer" aria-hidden="true"><i style="transform: scaleX(${width / 100})"></i></div>` : `<p class="note">The timer starts after the first reading.</p>`}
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
          <button type="submit" ${me?.submitted || !open ? "disabled" : ""}>${me?.submitted ? "Sent" : "Submit"}</button>
        </form>
      </div>`}
  `;
}

function revealHtml(): string {
  const reveal = state.reveal;
  if (!reveal) return `<p class="lede">Marking the spellings…</p>`;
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
    <div class="reactions">
      ${["Nice", "Close", "Wow", "Unlucky"].map((text) => `<button type="button" data-react="${text}">${text}</button>`).join("")}
    </div>
  `;
}

function boardHtml(): string {
  const rows = state.board ?? [];
  return `
    <h2>Scores</h2>
    <ol class="board">
      ${rows.map((row) => `
        <li>
          <span>${row.rank}</span>
          <span>${escapeHtml(row.nickname)}</span>
          <span>${row.score}</span>
          <span class="${row.delta > 0 ? "up" : row.delta < 0 ? "down" : ""}">${row.delta > 0 ? `up ${row.delta}` : row.delta < 0 ? `down ${Math.abs(row.delta)}` : ""}</span>
        </li>`).join("")}
    </ol>
  `;
}

function podiumHtml(): string {
  const podium = state.podium;
  const snap = state.snapshot;
  if (!podium) return `<p class="lede">Counting the scores…</p>`;
  const first = podium.rows[0];
  const second = podium.rows[1];
  const third = podium.rows[2];
  const me = you();
  return `
    <p class="note">The night is over</p>
    <h1>${first ? escapeHtml(first.nickname) : "Nobody"} wins.</h1>
    <div class="podium">
      ${placeHtml(second, "Second")}
      ${placeHtml(first, "First", true)}
      ${placeHtml(third, "Third")}
    </div>
    <section class="awards">
      <h2>Awards</h2>
      ${podium.awards.length ? podium.awards.map((award) => `<article><strong>${escapeHtml(award.title)}</strong><div>${escapeHtml(award.nickname)} · ${escapeHtml(award.detail)}</div></article>`).join("") : `<p class="note">No extra awards this time.</p>`}
    </section>
    <section class="recap">
      <h2>The words</h2>
      <ul class="players">${podium.words.map((item) => `<li><span>${escapeHtml(spellingLine(item.word, item.accepted ?? []))}</span><span class="meta">${escapeHtml(item.sentence)}</span></li>`).join("")}</ul>
    </section>
    ${me?.host ? `
      <div class="stack">
        <button class="primary" id="again" type="button">Play again</button>
      </div>
      <label class="field"><span>Difficulty</span></label>
      <div class="segment" id="difficulty">
        ${DIFFICULTIES.map((item) => `<button type="button" data-difficulty="${item.id}" aria-pressed="${snap?.settings.difficulty === item.id}">${item.label}</button>`).join("")}
      </div>
      <label class="field"><span>Category</span>
        <select id="category">${CATEGORIES.map((item) => `<option value="${item.id}" ${snap?.settings.category === item.id ? "selected" : ""}>${item.label}</option>`).join("")}</select>
      </label>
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
  await QRCode.toCanvas(canvas, `${location.origin}/j/${state.code}`, { width: 148, margin: 1, color: { dark: "#1c1915", light: "#ffffff" } });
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
  document.querySelector("#go-create")?.addEventListener("click", async () => {
    await unlockAudio();
    state.screen = "create";
    state.error = "";
    render();
  });
  document.querySelector("#go-join")?.addEventListener("click", async () => {
    await unlockAudio();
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
      send({ type: "updateSettings", difficulty: state.snapshot.settings.difficulty, category: state.category, rounds: state.snapshot.settings.rounds });
    }
  });
  document.querySelectorAll<HTMLButtonElement>("[data-difficulty]").forEach((button) => {
    button.addEventListener("click", () => {
      state.difficulty = button.dataset.difficulty as Difficulty;
      if (state.podium && state.snapshot) {
        send({ type: "updateSettings", difficulty: state.difficulty, category: state.snapshot.settings.category, rounds: state.snapshot.settings.rounds });
      }
      render();
    });
  });
  document.querySelectorAll<HTMLButtonElement>("[data-rounds]").forEach((button) => {
    button.addEventListener("click", () => {
      state.rounds = Number(button.dataset.rounds);
      render();
    });
  });
  document.querySelector("#create")?.addEventListener("click", async () => {
    await unlockAudio();
    send({ type: "create", nickname: state.nickname, difficulty: state.difficulty, category: state.category, rounds: state.rounds });
  });
  document.querySelector("#join")?.addEventListener("click", async () => {
    await unlockAudio();
    send({ type: "join", code: state.joinCode, nickname: state.nickname });
  });
  document.querySelector("#ready")?.addEventListener("click", async () => {
    await unlockAudio();
    const me = you();
    send({ type: "ready", ready: !me?.ready });
    tone("tick");
  });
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
  document.querySelector("#tap-hear")?.addEventListener("click", async () => {
    await unlockAudio();
    if (state.round) void playSequence(state.round, ++playToken);
  });
  document.querySelectorAll<HTMLButtonElement>("[data-hear]").forEach((button) => {
    button.addEventListener("click", async () => {
      await unlockAudio();
      if (!state.round) return;
      playToken++;
      const kind = button.dataset.hear as "word" | "slow" | "sentence";
      const ok = await playClip(state.round.clips[kind].url);
      if (!ok) {
        state.hearFailed = true;
        render();
      }
    });
  });
  document.querySelector("#answer-form")?.addEventListener("submit", (event) => {
    event.preventDefault();
    const input = document.querySelector<HTMLInputElement>("#answer");
    if (!input) return;
    send({ type: "submit", text: input.value });
    haptic(12);
  });
  document.querySelectorAll<HTMLButtonElement>("[data-react]").forEach((button) => {
    button.addEventListener("click", () => send({ type: "react", text: button.dataset.react }));
  });
  document.querySelector("#again")?.addEventListener("click", () => send({ type: "playAgain" }));
  const answer = document.querySelector<HTMLInputElement>("#answer");
  if (answer && state.snapshot?.phase === "answer" && !you()?.submitted && !answer.value) answer.focus();
}

function fitDock(): void {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const hidden = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
  document.documentElement.style.setProperty("--dock", `${hidden}px`);
}

window.visualViewport?.addEventListener("resize", fitDock);
window.visualViewport?.addEventListener("scroll", fitDock);

window.setInterval(() => {
  if (state.snapshot?.phase === "answer" || state.snapshot?.phase === "listen") {
    const timer = document.querySelector<HTMLElement>(".timer > i");
    const round = state.round;
    if (timer && round && state.snapshot.phase === "answer") {
      const left = Math.max(0, round.answerClosesAt - serverNow());
      const total = Math.max(1, round.answerClosesAt - round.answerOpensAt);
      timer.style.transform = `scaleX(${left / total})`;
    }
  }
}, 200);

if (codeFromLocation()) {
  state.joinCode = codeFromLocation();
  state.screen = "join";
}

render();
connect();
void isUnlocked;
