import type { Award, LeaderboardRow, LobbySnapshot, PublicPlayer, RevealAttempt } from "./protocol.js";

/** Loose TV payloads. Extra fields from later game modes are ignored unless a renderer uses them. */
export interface TvClip {
  url: string;
  durationMs: number;
}

export interface TvRound {
  round: number;
  total: number;
  final: boolean;
  categoryLabel: string;
  clips: { word: TvClip; slow: TvClip; sentence: TvClip };
  playAt: number;
  answerOpensAt: number;
  answerClosesAt: number;
  serverNow: number;
  speak: boolean;
  speakerName: string | null;
  answered?: number;
  answering?: number;
  prompt?: string;
  game?: string;
}

export interface TvReveal {
  word: string;
  sentence: string;
  accepted: string[];
  attempts: RevealAttempt[];
  serverNow: number;
  nextAt: number;
}

export interface TvBoard {
  rows: LeaderboardRow[];
  serverNow: number;
  nextAt: number;
  upcomingFinal: boolean;
}

export interface TvPodium {
  rows: LeaderboardRow[];
  awards: Award[];
  words: { word: string; sentence: string; accepted: string[] }[];
  serverNow: number;
  finaleStartsAt: number;
  finaleEndsAt: number;
}

export interface TvTeamRow {
  id: string;
  name: string;
  score: number;
  rank?: number;
}

export interface TvMathsPrompt {
  prompt: string;
  answered?: number;
  answering?: number;
}

export interface TvExtras {
  teams?: TvTeamRow[];
  maths?: TvMathsPrompt;
}

export type TvIncoming =
  | { type: "pong"; t: number; serverNow: number }
  | { type: "error"; code: string; message: string }
  | { type: "watching"; code: string }
  | { type: "roomGone"; message: string }
  | { type: "state"; snapshot: LobbySnapshot }
  | ({ type: "round" } & TvRound)
  | ({ type: "reveal" } & TvReveal)
  | ({ type: "leaderboard" } & TvBoard)
  | ({ type: "podium" } & TvPodium)
  | { type: "submitted"; playerId: string; nickname: string }
  | { type: "reaction"; playerId: string; nickname: string; text: string }
  | { type: "notice"; message: string }
  | { type: string; [key: string]: unknown };

export function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

export function readString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

export function readNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function readPlayers(snapshot: LobbySnapshot | null): PublicPlayer[] {
  return Array.isArray(snapshot?.players) ? snapshot.players : [];
}

export function extrasFrom(payload: unknown): TvExtras {
  const record = asRecord(payload);
  if (!record) return {};
  const extras: TvExtras = {};
  if (Array.isArray(record.teams)) {
    extras.teams = record.teams.flatMap((item) => {
      const row = asRecord(item);
      if (!row) return [];
      const name = readString(row.name);
      if (!name) return [];
      return [{
        id: readString(row.id, name),
        name,
        score: readNumber(row.score),
        rank: typeof row.rank === "number" ? row.rank : undefined,
      }];
    });
  }
  const maths = asRecord(record.maths) ?? asRecord(record.question);
  if (maths) {
    const prompt = readString(maths.prompt) || readString(maths.text);
    if (prompt) {
      extras.maths = {
        prompt,
        answered: typeof maths.answered === "number" ? maths.answered : undefined,
        answering: typeof maths.answering === "number" ? maths.answering : undefined,
      };
    }
  }
  return extras;
}

export function clipFrom(value: unknown): TvClip {
  const record = asRecord(value);
  return {
    url: readString(record?.url),
    durationMs: readNumber(record?.durationMs),
  };
}
