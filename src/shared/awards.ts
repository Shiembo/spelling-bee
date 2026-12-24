import type { Award } from "./protocol.js";
import type { EnginePlayer, GameRoom } from "./engine.js";

function rankedPlayers(room: GameRoom): EnginePlayer[] {
  return [...room.players].sort((a, b) => b.score - a.score || a.nickname.localeCompare(b.nickname));
}

function rankOf(room: GameRoom, playerId: string): number {
  return rankedPlayers(room).findIndex((player) => player.id === playerId) + 1;
}

export function noteRoundRanks(room: GameRoom): void {
  rankedPlayers(room).forEach((player, index) => {
    const rank = index + 1;
    if (player.worstRank == null || rank > player.worstRank) player.worstRank = rank;
  });
}

export function noteWrongAttempt(
  player: EnginePlayer,
  prompt: string,
  attempt: string,
  distance: number,
): void {
  const typed = attempt.trim();
  if (!typed || distance <= 0) return;
  if (!player.furthestMiss || distance > player.furthestMiss.distance) {
    player.furthestMiss = { prompt, attempt: typed, distance };
  }
}

export function resetAwardStats(room: GameRoom): void {
  for (const player of room.players) {
    player.worstRank = null;
    player.furthestMiss = null;
    player.doubleItPaid = false;
  }
}

function seconds(ms: number): string {
  return (Math.max(0, ms) / 1000).toFixed(1);
}

function award(id: string, title: string, detail: string, player: EnginePlayer): Award | null {
  if (!detail.trim() || !player.nickname.trim()) return null;
  return { id, title, detail, playerId: player.id, nickname: player.nickname };
}

export function buildFunAwards(room: GameRoom): Award[] {
  const candidates: Award[] = [];
  const players = room.players.filter((player) => !player.waiting || player.score > 0 || player.correctCount > 0);

  const fastest = [...players]
    .filter((player) => player.fastestMs != null)
    .sort((a, b) => (a.fastestMs ?? 0) - (b.fastestMs ?? 0) || a.nickname.localeCompare(b.nickname))[0];
  if (fastest?.fastestMs != null) {
    const item = award("fastest", "Fastest fingers", `${seconds(fastest.fastestMs)} seconds on a correct answer`, fastest);
    if (item) candidates.push(item);
  }

  const streaker = [...players].sort((a, b) => b.bestStreak - a.bestStreak || a.nickname.localeCompare(b.nickname))[0];
  if (streaker && streaker.bestStreak >= 2) {
    const item = award("streak", "Longest streak", `${streaker.bestStreak} correct in a row`, streaker);
    if (item) candidates.push(item);
  }

  if (players.length >= 2) {
    const comeback = [...players]
      .map((player) => {
        const finalRank = rankOf(room, player.id) || players.length;
        const worst = player.worstRank ?? finalRank;
        return { player, climb: worst - finalRank, worst, finalRank };
      })
      .filter((entry) => entry.climb >= 1)
      .sort((a, b) => b.climb - a.climb || a.finalRank - b.finalRank || a.player.nickname.localeCompare(b.player.nickname))[0];
    if (comeback) {
      const item = award(
        "comeback",
        "Biggest comeback",
        `Climbed from ${ordinal(comeback.worst)} to ${ordinal(comeback.finalRank)}`,
        comeback.player,
      );
      if (item) candidates.push(item);
    }
  }

  const brave = [...players]
    .filter((player) => player.doubleItPaid)
    .sort((a, b) => b.score - a.score || a.nickname.localeCompare(b.nickname))[0];
  if (brave) {
    const item = award("brave", "Bravest", "Played Double It and it paid off", brave);
    if (item) candidates.push(item);
  }

  const creative = [...players]
    .filter((player) => player.furthestMiss?.attempt.trim())
    .sort((a, b) => (b.furthestMiss?.distance ?? 0) - (a.furthestMiss?.distance ?? 0) || a.nickname.localeCompare(b.nickname))[0];
  if (creative?.furthestMiss?.attempt.trim()) {
    const typed = creative.furthestMiss.attempt.trim();
    const prompt = creative.furthestMiss.prompt.trim();
    if (typed && prompt) {
      const item = award("creative", "Most creative answer", `Typed “${typed}” for ${prompt}`, creative);
      if (item) candidates.push(item);
    }
  }

  const perfect = players.find((player) => player.correctCount === room.settings.rounds && room.settings.rounds > 0);
  if (perfect) {
    const item = award("perfect", "Clean sheet", "Every question answered correctly", perfect);
    if (item) candidates.push(item);
  }

  return spreadAwards(candidates, 4);
}

export function spreadAwards(candidates: Award[], limit: number): Award[] {
  const picked: Award[] = [];
  const used = new Set<string>();
  for (const item of candidates) {
    if (picked.length >= limit) break;
    if (!item.detail.trim() || !item.nickname.trim()) continue;
    if (used.has(item.playerId)) continue;
    picked.push(item);
    used.add(item.playerId);
  }
  for (const item of candidates) {
    if (picked.length >= limit) break;
    if (!item.detail.trim() || !item.nickname.trim()) continue;
    if (picked.some((entry) => entry.id === item.id)) continue;
    picked.push(item);
  }
  return picked;
}

function ordinal(rank: number): string {
  if (rank === 1) return "1st";
  if (rank === 2) return "2nd";
  if (rank === 3) return "3rd";
  return `${rank}th`;
}
