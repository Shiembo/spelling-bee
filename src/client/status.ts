import type { LobbySnapshot } from "../shared/protocol";

export interface StatusModel {
  now: string;
  next: string;
  announce: string;
  progress: string;
  endsAt: number | null;
  spanMs: number | null;
  count: number | null;
}

export function secondsLeft(endsAt: number | null | undefined, now: number): number {
  if (endsAt == null) return 0;
  return Math.max(0, Math.ceil((endsAt - now) / 1000));
}

export function hostName(snap: LobbySnapshot): string {
  return snap.players.find((player) => player.id === snap.hostId)?.nickname ?? "the host";
}

export function scoresCountdownLabel(maths: boolean, upcomingFinal: boolean, seconds: number): string {
  const unit = maths ? "question" : "word";
  if (upcomingFinal) return maths ? `Final question, double points, in ${seconds}` : `Final word, double points, in ${seconds}`;
  return `Next ${unit} in ${seconds}`;
}

export function statusStripHtml(model: StatusModel): string {
  const showCount = model.count != null;
  const width = model.spanMs && model.endsAt != null ? 100 : 0;
  return `
    <div class="status-strip" data-testid="status-strip">
      <div class="status-copy">
        <p class="status-now" data-testid="status-now">${model.now}</p>
        <p class="status-next" data-testid="status-next">${model.next}</p>
        ${model.progress ? `<p class="status-progress" data-testid="round-progress">${model.progress}</p>` : ""}
      </div>
      ${showCount ? `
        <div class="status-meter" aria-hidden="true">
          <span class="status-count" data-testid="status-count" data-count>${model.count}</span>
          <span class="status-bar"><i data-bar style="transform: scaleX(${width / 100})"></i></span>
        </div>` : ""}
      <p class="sr-only" aria-live="polite" data-status-live>${model.announce}</p>
    </div>
  `;
}

export function paintStatusClock(now: number, endsAt: number | null, spanMs: number | null, label?: (seconds: number) => string): void {
  if (endsAt == null) return;
  const seconds = secondsLeft(endsAt, now);
  document.querySelectorAll<HTMLElement>("[data-count]").forEach((node) => {
    node.textContent = String(seconds);
  });
  if (label) {
    document.querySelectorAll<HTMLElement>("[data-count-label]").forEach((node) => {
      node.textContent = label(seconds);
    });
  }
  const left = Math.max(0, endsAt - now);
  const ratio = spanMs && spanMs > 0 ? Math.max(0, Math.min(1, left / spanMs)) : 0;
  document.querySelectorAll<HTMLElement>("[data-bar]").forEach((node) => {
    node.style.transform = `scaleX(${ratio})`;
  });
  document.querySelectorAll<HTMLElement>("[data-seconds]").forEach((node) => {
    node.textContent = String(seconds);
  });
}

export function lobbyStatus(snap: LobbySnapshot, youId: string): StatusModel {
  const me = snap.players.find((player) => player.id === youId);
  const connected = snap.players.filter((player) => player.connected);
  const waiting = connected.filter((player) => !player.ready);
  const host = me?.host === true;
  const readyCount = connected.filter((player) => player.ready).length;
  let next = "The game starts when everyone ready is in.";
  if (waiting.length === 1) next = "Waiting for 1 player to tap ready.";
  else if (waiting.length > 1) next = `Waiting for ${waiting.length} players to tap ready.`;
  else if (readyCount) next = "Everyone here is ready.";
  if (host) next = `${next} You can start early.`;
  else next = `${next} ${hostName(snap)} can start early.`;
  const now = me?.ready ? "You're ready" : "Tap ready";
  return {
    now,
    next,
    announce: `${now}. ${next}`,
    progress: "",
    endsAt: null,
    spanMs: null,
    count: null,
  };
}

export function waitingLine(snap: LobbySnapshot, submitted: boolean, maths: boolean): string {
  const active = snap.players.filter((player) => !player.waiting);
  const still = active.filter((player) => !player.submitted);
  if (!submitted) return maths ? "Type the answer" : "Type the word";
  if (still.length === 0) return "Everyone is in";
  return still.length === 1 ? "1 still answering" : `${still.length} still answering`;
}
