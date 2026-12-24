import type { LobbySnapshot } from "../shared/protocol";

export interface ForfeitView {
  text: string;
  names: string[];
  playerIds: string[];
  teamName?: string;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export function forfeitLobbyHtml(snap: LobbySnapshot, host: boolean): string {
  const on = snap.settings.forfeitsEnabled !== false;
  if (!host) {
    return `<p class="note" data-testid="forfeit-setting">${on ? "Forfeits are on. Last place gets a silly dare." : "Forfeits are off."}</p>`;
  }
  return `
    <div class="forfeit-toggle" data-testid="forfeit-setting">
      <p class="kicker">Forfeits</p>
      <div class="segment" id="forfeit-mode">
        <button type="button" data-forfeits="on" aria-pressed="${on}">Forfeits on</button>
        <button type="button" data-forfeits="off" aria-pressed="${!on}">Forfeits off</button>
      </div>
      <p class="note">On by default. After the winner celebration, last place gets a silly dare to do in the room.</p>
    </div>
  `;
}

export function forfeitCardHtml(forfeit: ForfeitView | null | undefined, playerId: string, host: boolean): string {
  if (!forfeit?.text.trim() || !forfeit.names.length) return "";
  const who = forfeit.teamName
    ? `${forfeit.teamName} (${joinNames(forfeit.names)})`
    : joinNames(forfeit.names);
  const canSwap = host || forfeit.playerIds.includes(playerId);
  return `
    <section class="forfeit-card" data-testid="forfeit-card">
      <h2>Forfeit</h2>
      <p class="note">${escapeHtml(who)}, you came last. Here is a silly dare for the room:</p>
      <p data-testid="forfeit-text"><strong>${escapeHtml(forfeit.text)}</strong></p>
      ${canSwap ? `<button class="secondary" id="next-forfeit" type="button">Give me another</button>` : `<p class="note">The dare stays until someone asks for another.</p>`}
    </section>
  `;
}
