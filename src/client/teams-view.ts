import type { LobbySnapshot, TeamStanding } from "../shared/protocol";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
}

export function teamLobbyHtml(snap: LobbySnapshot, host: boolean, myTeamId: string | null = null): string {
  if (!snap.settings.teamMode && !host) return "";
  const teams = snap.teams ?? [];
  return `
    <section class="team-panel" data-testid="team-panel">
      ${host ? `
        <div class="segment" id="team-mode">
          <button type="button" data-teams="off" aria-pressed="${!snap.settings.teamMode}">Teams off</button>
          <button type="button" data-teams="on" aria-pressed="${snap.settings.teamMode}">Teams on</button>
        </div>
        ${snap.settings.teamMode ? `
          <div class="segment" id="team-count">
            ${[2, 3, 4].map((count) => `<button type="button" data-team-count="${count}" aria-pressed="${snap.settings.teamCount === count}">${count} teams</button>`).join("")}
          </div>
          <button class="secondary" id="shuffle-teams" type="button">Shuffle teams</button>
        ` : ""}
      ` : `<p class="note">Teams are on.</p>`}
      ${snap.settings.teamMode ? `
        <div class="team-picks">
          ${teams.map((team) => `<button type="button" data-pick-team="${escapeHtml(team.id)}" aria-pressed="${team.id === myTeamId}" style="--team:${escapeHtml(team.colour)}">${escapeHtml(team.name)} · ${team.memberCount}</button>`).join("")}
        </div>
      ` : ""}
    </section>
  `;
}

export function teamStandingsHtml(teams: TeamStanding[] | undefined): string {
  if (!teams?.length) return "";
  return `
    <ol class="team-standings" data-testid="team-standings">
      ${teams.map((team) => `
        <li>
          <span class="team-swatch" style="background:${escapeHtml(team.colour)}"></span>
          <span>${team.rank}. ${escapeHtml(team.name)}</span>
          <span>${team.score}</span>
        </li>`).join("")}
    </ol>
  `;
}

export function teamOf(snap: LobbySnapshot | null, playerId: string): TeamStanding | undefined {
  const teamId = snap?.players.find((player) => player.id === playerId)?.teamId;
  return snap?.teams?.find((team) => team.id === teamId);
}
