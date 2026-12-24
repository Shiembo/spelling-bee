import "./maths.css";
import { DIFFICULTIES, type Difficulty } from "../shared/constants";
import {
  MATHS_DIFFICULTY_HINTS,
  MATHS_TOPICS,
  formatSeconds,
  topicLabel,
  spokenMathsPrompt,
  type GameId,
  type MathsTopic,
} from "../shared/maths";
import type { Award, LeaderboardRow, LobbySnapshot, RevealAttempt } from "../shared/protocol";

export function escapeMath(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

export function isMathsSettings(settings: { game?: GameId } | null | undefined): boolean {
  return settings?.game === "maths";
}

export function gamePickerHtml(game: GameId, id = "game"): string {
  return `
    <p class="kicker">Game</p>
    <div class="tiles" id="${id}">
      <button class="tile" type="button" data-game="spelling" aria-pressed="${game === "spelling"}">Spelling<small>Hear it and spell it</small></button>
      <button class="tile" type="button" data-game="maths" aria-pressed="${game === "maths"}">Quick Maths<small>Fastest right answer</small></button>
      <button class="tile" type="button" data-game="knowledge" aria-pressed="${game === "knowledge"}">General Knowledge<small>Type what you know</small></button>
    </div>
  `;
}

export function mathsTopicHtml(topic: MathsTopic): string {
  return `
    <label class="field"><span>Topic</span>
      <select id="topic">${MATHS_TOPICS.map((item) => `<option value="${item.id}" ${topic === item.id ? "selected" : ""}>${item.label}</option>`).join("")}</select>
    </label>
  `;
}

export function mathsDifficultyHint(difficulty: Difficulty): string {
  return MATHS_DIFFICULTY_HINTS[difficulty];
}

export function mathsLobbyNote(snap: LobbySnapshot): string {
  const topic = topicLabel(snap.settings.topic ?? "mix");
  return `${snap.settings.difficulty} · ${topic} · ${snap.settings.rounds} rounds`;
}

export function mathsCreateHint(game: GameId, difficulty: Difficulty): string {
  if (game === "maths") return mathsDifficultyHint(difficulty);
  if (game === "knowledge") return difficulty === "easy" ? "Well-known facts" : difficulty === "hard" ? "Harder facts, still one answer" : "A bit more detail";
  return DIFFICULTIES.find((item) => item.id === difficulty)?.hint ?? "";
}

export function mathsRoundHtml(input: {
  round: number;
  total: number;
  final: boolean;
  nickname: string;
  topic: string;
  prompt: string;
  waiting: boolean;
  open: boolean;
  submitted: boolean;
  sending?: boolean;
  width: number;
  submittedNames: string[];
  notice: string;
  error: string;
  banner?: string;
}): string {
  return `
    <div class="round-bar">
      <div class="pips" aria-label="Round ${input.round} of ${input.total}">${Array.from({ length: input.total }, (_, index) => `<i class="${index < input.round ? "on" : ""}"></i>`).join("")}</div>
      <div class="timer-ring" data-seconds data-testid="seconds-left"></div>
      <span class="sr-only">${escapeMath(input.nickname)}</span>
    </div>
    <div class="listen-stage round-stage">
      ${input.final ? `<p class="note" data-testid="double-points">Last question. Double points.</p>` : ""}
      ${input.banner ?? ""}
      ${input.waiting ? `<p class="lede">You joined during a round. You can play from the next one.</p>` : `<p class="round-cue">${input.submitted ? "Locked in" : input.sending ? "Sending…" : "Type the answer"}</p>`}
      <div class="math-question" data-testid="math-question" aria-label="${escapeMath(spokenMathsPrompt(input.prompt))}">${escapeMath(input.prompt)}</div>
      <p class="submitted">${input.submittedNames.length ? `In: ${input.submittedNames.map(escapeMath).join(", ")}` : "Nobody has sent an answer yet."}</p>
      ${input.notice ? `<p class="notice">${escapeMath(input.notice)}</p>` : ""}
      ${input.error ? `<p class="error">${escapeMath(input.error)}</p>` : ""}
    </div>
    ${input.waiting ? "" : `
      <div class="dock">
        <form id="answer-form">
          <label class="field" style="margin:0">
            <span>Your answer</span>
            <input id="answer" type="text" name="answer" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="off" ${input.submitted || !input.open ? "disabled" : ""} />
          </label>
          <button type="submit" ${input.submitted || input.sending || !input.open ? "disabled" : ""}>${input.submitted ? "Sent" : input.sending ? "Sending…" : "Submit"}</button>
        </form>
        <div class="math-pad" data-testid="math-pad">
          ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((digit) => `<button type="button" data-math="${digit}" ${input.submitted || !input.open ? "disabled" : ""}>${digit}</button>`).join("")}
          <button type="button" data-math="clear" ${input.submitted || !input.open ? "disabled" : ""}>Clear</button>
          <button type="button" data-math="0" ${input.submitted || !input.open ? "disabled" : ""}>0</button>
          <button type="button" data-math="enter" ${input.submitted || !input.open ? "disabled" : ""}>Enter</button>
        </div>
      </div>`}
  `;
}

export function mathsRevealHtml(input: {
  prompt: string;
  answer: number;
  working: string;
  fastest: { nickname: string; elapsedMs: number }[];
  you: RevealAttempt | null;
  attempts: RevealAttempt[];
  reactions: string;
  extra?: string;
}): string {
  const first = firstRevealLine(input.fastest);
  const rest = input.fastest.filter((entry, index) => index > 0 && entry.elapsedMs !== input.fastest[0]?.elapsedMs).slice(0, 3);
  return `
    <p class="note">The question</p>
    <div class="math-question" data-testid="math-question" aria-label="${escapeMath(spokenMathsPrompt(input.prompt))}">${escapeMath(input.prompt)}</div>
    <p class="note">The answer</p>
    <div class="reveal-word" data-testid="reveal-answer">${input.answer}</div>
    <p class="math-working" data-testid="math-working">${escapeMath(input.working)}</p>
    <p class="math-first" data-testid="math-first">${escapeMath(first)}</p>
    ${rest.length ? `<p class="note">${rest.map((entry) => `${escapeMath(entry.nickname)}, ${formatSeconds(entry.elapsedMs)} seconds`).join(" · ")}</p>` : ""}
    <p class="stamp ${input.you?.correct ? "" : "bad"}">${input.you?.correct ? "Correct!" : "So close!"}</p>
    <p class="earn ${input.you?.correct ? "is-right" : "is-wrong"}"><b data-earn="${input.you?.points ?? 0}">0</b><span>points</span></p>
    <p class="result-line ${input.you?.correct ? "is-right" : "is-wrong"}">${input.you?.correct ? `Correct. ${input.you.points} points.` : "Wrong. No points."}</p>
    <ul class="score-chips">
      ${input.attempts.map((attempt) => `<li><span>${escapeMath(attempt.nickname)}</span><strong>${attempt.correct ? `+${attempt.points}` : "0"}</strong></li>`).join("")}
    </ul>
    ${input.extra ?? ""}
    ${input.reactions}
  `;
}

export function firstRevealLine(fastest: { nickname: string; elapsedMs: number }[]): string {
  if (!fastest.length) return "Nobody got it right.";
  const best = fastest[0]!.elapsedMs;
  const names = fastest.filter((entry) => entry.elapsedMs === best).map((entry) => entry.nickname);
  const label = names.length === 1 ? names[0]! : names.join(" and ");
  return `First: ${label}, ${formatSeconds(best)} seconds`;
}

export function mathsPodiumRecap(questions: { prompt: string; answer: number; working: string }[]): string {
  return `
    <section class="recap">
      <h2>The questions</h2>
      <ul class="players">${questions.map((item) => `<li><span>${escapeMath(item.prompt)} = ${item.answer}</span><span class="meta">${escapeMath(item.working)}</span></li>`).join("")}</ul>
    </section>
  `;
}

export function mathsPlayAgainHtml(snap: LobbySnapshot | null, difficulty: Difficulty, topic: MathsTopic): string {
  return `
    ${gamePickerHtml(snap?.settings.game ?? "maths", "game-again")}
    <label class="field"><span>Difficulty</span></label>
    <div class="segment" id="difficulty">
      ${DIFFICULTIES.map((item) => `<button type="button" data-difficulty="${item.id}" aria-pressed="${difficulty === item.id}">${item.label}</button>`).join("")}
    </div>
    ${mathsTopicHtml(topic)}
  `;
}

export function bindMathPad(onEnter: () => void): void {
  document.querySelectorAll<HTMLButtonElement>("[data-math]").forEach((button) => {
    button.addEventListener("click", () => {
      const input = document.querySelector<HTMLInputElement>("#answer");
      if (!input || input.disabled) return;
      const key = button.dataset.math;
      if (key === "clear") input.value = "";
      else if (key === "enter") onEnter();
      else if (key && input.value.length < 6) input.value += key;
    });
  });
}

export function mathsAwardsFallback(awards: Award[], rows: LeaderboardRow[]): Award[] {
  void rows;
  return awards;
}
