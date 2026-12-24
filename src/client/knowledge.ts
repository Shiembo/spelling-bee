import type { Difficulty } from "../shared/constants";
import { KNOWLEDGE_HINTS, subjectLabel, type KnowledgePick } from "../shared/knowledge";
import type { LobbySnapshot, RevealAttempt } from "../shared/protocol";
import { formatSeconds } from "../shared/maths";

export function escapeKnowledge(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

export function isKnowledgeSettings(settings: { game?: string } | null | undefined): boolean {
  return settings?.game === "knowledge";
}

export function knowledgeHint(difficulty: Difficulty): string {
  return KNOWLEDGE_HINTS[difficulty];
}

export function knowledgeSubjectHtml(subject: KnowledgePick, subjects: { id: string; label: string }[]): string {
  const options = [{ id: "mix", label: "Mix it up" }, ...subjects];
  return `
    <p class="kicker">Subject</p>
    <div class="tiles" id="subject-tiles">
      ${options.map((item) => `<button class="tile" type="button" data-subject="${item.id}" aria-pressed="${subject === item.id}">${escapeKnowledge(item.label)}</button>`).join("")}
    </div>
  `;
}

export function knowledgeLobbyNote(snap: LobbySnapshot): string {
  return `${snap.settings.difficulty} · ${subjectLabel(snap.settings.subject ?? "mix")} · ${snap.settings.rounds} rounds`;
}

export function knowledgeRoundHtml(input: {
  round: number;
  total: number;
  final: boolean;
  prompt: string;
  waiting: boolean;
  open: boolean;
  submitted: boolean;
  sending?: boolean;
  submittedNames: string[];
  notice: string;
  error: string;
  hintHtml: string;
  banner?: string;
}): string {
  return `
    <div class="round-bar">
      <div class="pips" aria-label="Round ${input.round} of ${input.total}">${Array.from({ length: input.total }, (_, index) => `<i class="${index < input.round ? "on" : ""}"></i>`).join("")}</div>
      <div class="timer-ring" data-seconds data-testid="seconds-left"></div>
    </div>
    <div class="listen-stage round-stage">
      ${input.final ? `<p class="note" data-testid="double-points">Last question. Double points.</p>` : ""}
      ${input.banner ?? ""}
      <p class="round-cue">${input.waiting ? "Next question soon" : input.submitted ? "Locked in" : input.sending ? "Sending…" : "Type the answer"}</p>
      <p class="lede">${input.waiting ? "You joined during a round. You can play from the next one." : "Read the question, then type what you know."}</p>
      <div class="math-question" data-testid="knowledge-question">${escapeKnowledge(input.prompt)}</div>
      ${input.hintHtml}
      <p class="submitted">${input.submittedNames.length ? `In: ${input.submittedNames.map(escapeKnowledge).join(", ")}` : "Nobody has sent an answer yet."}</p>
      ${input.notice ? `<p class="notice">${escapeKnowledge(input.notice)}</p>` : ""}
      ${input.error ? `<p class="error">${escapeKnowledge(input.error)}</p>` : ""}
    </div>
    ${input.waiting ? "" : `
      <div class="dock">
        <form id="answer-form">
          <label class="field" style="margin:0">
            <span>Your answer</span>
            <input id="answer" type="text" name="answer" maxlength="60" autocomplete="off" autocapitalize="off" spellcheck="false" ${input.submitted || !input.open ? "disabled" : ""} />
          </label>
          <button type="submit" ${input.submitted || input.sending || !input.open ? "disabled" : ""}>${input.submitted ? "Sent" : input.sending ? "Sending…" : "Submit"}</button>
        </form>
      </div>`}
  `;
}

export function knowledgeRevealHtml(input: {
  prompt: string;
  answer: string;
  fact: string;
  fastest: { nickname: string; elapsedMs: number }[];
  you: RevealAttempt | null;
  attempts: RevealAttempt[];
  reactions: string;
  extra?: string;
}): string {
  const first = input.fastest[0];
  const leaders = first ? input.fastest.filter((entry) => entry.elapsedMs === first.elapsedMs).map((entry) => entry.nickname) : [];
  const line = !first ? "Nobody got it right." : `First: ${leaders.join(" and ")}, ${formatSeconds(first.elapsedMs)} seconds`;
  return `
    <p class="note">The question</p>
    <div class="math-question" data-testid="knowledge-question">${escapeKnowledge(input.prompt)}</div>
    <p class="note">The answer</p>
    <div class="reveal-word" data-testid="reveal-answer">${escapeKnowledge(input.answer)}</div>
    <p class="lede" data-testid="knowledge-fact">${escapeKnowledge(input.fact)}</p>
    <p class="math-first" data-testid="knowledge-first">${escapeKnowledge(line)}</p>
    <p class="lede">${input.you?.correct ? `Correct. ${input.you.points} points.` : "Not this time. No points."}</p>
    <ul class="players reveal-attempts">
      ${input.attempts.map((attempt) => `<li><span>${escapeKnowledge(attempt.nickname)} · ${escapeKnowledge(attempt.attempt || "No answer")}</span><span class="meta">${attempt.correct ? `+${attempt.points}` : "0"}</span></li>`).join("")}
    </ul>
    ${input.extra ?? ""}
    ${input.reactions}
  `;
}

export function knowledgePodiumRecap(items: { question: string; answer: string; fact: string }[]): string {
  return `
    <section class="recap">
      <h2>The questions</h2>
      <ul class="players">${items.map((item) => `<li><span>${escapeKnowledge(item.question)}</span><span class="meta">${escapeKnowledge(item.answer)} · ${escapeKnowledge(item.fact)}</span></li>`).join("")}</ul>
    </section>
  `;
}
