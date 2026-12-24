import type { CategoryId, Difficulty } from "./constants.js";
import type { GameId, MathsTopic } from "./maths.js";

export type Phase =
  | "lobby"
  | "countdown"
  | "listen"
  | "answer"
  | "reveal"
  | "leaderboard"
  | "podium";

export interface PublicPlayer {
  id: string;
  nickname: string;
  ready: boolean;
  connected: boolean;
  host: boolean;
  score: number;
  streak: number;
  submitted: boolean;
  waiting: boolean;
}

export interface ClipRef {
  url: string;
  durationMs: number;
}

export interface RoomSettings {
  difficulty: Difficulty;
  category: CategoryId;
  rounds: number;
  speakerMode: "everyone" | "one";
  speakerId: string | null;
  game?: GameId;
  topic?: MathsTopic;
}

export const REACTIONS = ["👏", "🎉", "😮", "💛"] as const;

export interface LobbySnapshot {
  code: string;
  phase: Phase;
  settings: RoomSettings;
  players: PublicPlayer[];
  hostId: string;
  youId: string;
  countdownEndsAt: number | null;
  serverNow: number;
}

export interface RevealAttempt {
  playerId: string;
  nickname: string;
  attempt: string;
  correct: boolean;
  points: number;
  streak: number;
  elapsedMs?: number | null;
}

export interface LeaderboardRow {
  playerId: string;
  nickname: string;
  score: number;
  rank: number;
  previousRank: number;
  delta: number;
}

export interface Award {
  id: string;
  title: string;
  detail: string;
  playerId: string;
  nickname: string;
}

export type ClientMessage =
  | { type: "create"; nickname: string; difficulty: Difficulty; category: CategoryId; rounds: number; game?: GameId; topic?: MathsTopic }
  | { type: "join"; code: string; nickname: string; seatToken?: string }
  | { type: "ready"; ready: boolean }
  | { type: "start" }
  | { type: "submit"; text: string }
  | { type: "react"; text: string }
  | { type: "playAgain" }
  | { type: "updateSettings"; difficulty: Difficulty; category: CategoryId; rounds: number; game?: GameId; topic?: MathsTopic }
  | { type: "setSpeaker"; mode: "everyone" | "one"; playerId?: string }
  | { type: "skipFinale" }
  | { type: "ping"; t: number }
  | { type: "leave" };

export type ServerMessage =
  | { type: "error"; code: string; message: string }
  | { type: "joined"; seatToken: string; playerId: string; code: string; rejoin: boolean }
  | { type: "state"; snapshot: LobbySnapshot }
  | {
      type: "round";
      round: number;
      total: number;
      final: boolean;
      categoryLabel: string;
      clips: { word: ClipRef; slow: ClipRef; sentence: ClipRef };
      playAt: number;
      answerOpensAt: number;
      answerClosesAt: number;
      serverNow: number;
      waiting: boolean;
      speak: boolean;
      speakerName: string | null;
      prompt?: string;
      game?: GameId;
    }
  | { type: "submitted"; playerId: string; nickname: string }
  | {
      type: "reveal";
      word: string;
      sentence: string;
      accepted: string[];
      attempts: RevealAttempt[];
      you: RevealAttempt | null;
      serverNow: number;
      nextAt: number;
      prompt?: string;
      answer?: number;
      working?: string;
      fastest?: { nickname: string; elapsedMs: number }[];
      game?: GameId;
    }
  | { type: "leaderboard"; rows: LeaderboardRow[]; serverNow: number; nextAt: number; upcomingFinal: boolean }
  | {
      type: "podium";
      rows: LeaderboardRow[];
      awards: Award[];
      words: { word: string; sentence: string; accepted: string[] }[];
      serverNow: number;
      finaleStartsAt: number;
      finaleEndsAt: number;
      questions?: { prompt: string; answer: number; working: string }[];
      game?: GameId;
    }
  | { type: "reaction"; playerId: string; nickname: string; text: string }
  | { type: "pong"; t: number; serverNow: number }
  | { type: "notice"; message: string };
