import type { LobbySnapshot, PublicPlayer, RevealAttempt } from "../shared/protocol";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

export function youPlayer(snap: LobbySnapshot | null, playerId: string): PublicPlayer | null {
  return snap?.players.find((player) => player.id === playerId) ?? null;
}

export function doubleItCardHtml(snap: LobbySnapshot | null, playerId: string): string {
  const me = youPlayer(snap, playerId);
  if (!snap || !me) return "";
  if (me.waiting && snap.phase !== "leaderboard") return "";
  const lastBlocked = nextRoundNumber(snap) >= (snap.roundTotal ?? snap.settings.rounds);
  const between = snap.phase === "lobby" || snap.phase === "countdown" || snap.phase === "leaderboard";
  if (me.doubleItArmed) {
    return `
      <aside class="double-card is-on" data-testid="double-it-card">
        <p class="kicker">Double It</p>
        <p class="double-on" data-testid="double-it-on">Double It is on. This question scores double if you get it right.</p>
        <p class="note">If you miss it, the card is spent and you score nothing extra.</p>
      </aside>
    `;
  }
  if (me.doubleItUsed) {
    return `
      <aside class="double-card is-spent" data-testid="double-it-card">
        <p class="kicker">Double It</p>
        <p class="note">Your Double It card is spent.</p>
      </aside>
    `;
  }
  if (!between) return "";
  if (lastBlocked) {
    return `
      <aside class="double-card is-blocked" data-testid="double-it-card">
        <p class="kicker">Double It</p>
        <p class="note" data-testid="double-it-blocked">Double It cannot be used on the last question. That question is already worth double points.</p>
      </aside>
    `;
  }
  const lastChance = snap.phase === "leaderboard" && (snap.roundIndex ?? 0) === (snap.roundTotal ?? snap.settings.rounds) - 2;
  return `
    <aside class="double-card" data-testid="double-it-card">
      <p class="kicker">Double It</p>
      <p>You have one Double It card this game. Play it now, before the question is shown or heard, to double what you score.</p>
      ${lastChance ? `<p class="note" data-testid="double-it-last-chance">Last chance to play Double It. It cannot be used on the last question.</p>` : ""}
      <button class="primary" id="play-double-it" type="button">Play Double It</button>
    </aside>
  `;
}

export function doubleItRoundBanner(me: PublicPlayer | null): string {
  if (!me?.doubleItArmed) return "";
  return `<p class="double-on" data-testid="double-it-on">Double It is on. Get it right and this question scores double.</p>`;
}

export function doubleItRevealHtml(attempts: RevealAttempt[]): string {
  const played = attempts.filter((attempt) => attempt.doubled);
  if (!played.length) return "";
  return `
    <ul class="double-reveal" data-testid="double-it-reveal">
      ${played.map((attempt) => `
        <li>
          <strong>${escapeHtml(attempt.nickname)}</strong>
          ${attempt.doublePaid ? "played Double It and it paid off." : "played Double It. The card is spent."}
        </li>`).join("")}
    </ul>
  `;
}

function nextRoundNumber(snap: LobbySnapshot): number {
  if (snap.phase === "lobby" || snap.phase === "countdown") return 1;
  if (snap.phase === "leaderboard") return (snap.roundIndex ?? 0) + 1;
  return snap.roundIndex ?? 1;
}
