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
  teamId: string | null;
  hintUsed: boolean;
  doubleItUsed?: boolean;
  doubleItArmed?: boolean;
}

export interface TeamStanding {
  id: string;
  name: string;
  colour: string;
  score: number;
  memberCount: number;
  rank: number;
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
  teamMode: boolean;
  teamCount: 2 | 3 | 4;
  game?: GameId;
  topic?: MathsTopic;
  subject?: string;
  forfeitsEnabled?: boolean;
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
  teams: TeamStanding[];
  tvWatching?: boolean;
  knowledgeSubjects?: { id: string; label: string }[];
  /** When the current phase ends. Optional so older clients can ignore it. */
  phaseEndsAt?: number | null;
  roundIndex?: number;
  roundTotal?: number;
  paused?: boolean;
  pausedBy?: string;
  pausedAt?: number | null;
}

export interface RevealAttempt {
  playerId: string;
  nickname: string;
  attempt: string;
  correct: boolean;
  points: number;
  streak: number;
  elapsedMs?: number | null;
  doubled?: boolean;
  doublePaid?: boolean;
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
  | { type: "create"; nickname: string; difficulty: Difficulty; category: CategoryId; rounds: number; game?: GameId; topic?: MathsTopic; subject?: string; history?: unknown }
  | { type: "join"; code: string; nickname: string; seatToken?: string; history?: unknown }
  | { type: "ready"; ready: boolean }
  | { type: "start" }
  | { type: "submit"; text: string }
  | { type: "react"; text: string }
  | { type: "playAgain" }
  | { type: "updateSettings"; difficulty: Difficulty; category: CategoryId; rounds: number; game?: GameId; topic?: MathsTopic; subject?: string }
  | { type: "setSpeaker"; mode: "everyone" | "one"; playerId?: string }
  | { type: "skipFinale" }
  | { type: "setTeamMode"; enabled: boolean; count: number }
  | { type: "pickTeam"; teamId: string }
  | { type: "shuffleTeams" }
  | { type: "hint" }
  | { type: "playDoubleIt" }
  | { type: "setForfeits"; enabled: boolean }
  | { type: "nextForfeit" }
  | { type: "ping"; t: number }
  | { type: "leave" }
  | { type: "watch"; code: string }
  | { type: "pause" }
  | { type: "resume" }
  | { type: "removePlayer"; playerId: string }
  | { type: "restartGame" }
  | { type: "endGame" };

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
      hintAvailable?: boolean;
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
      wordId?: string;
      mathId?: string;
      knowledgeAnswer?: string;
      fact?: string;
      knowledgeId?: string;
    }
  | { type: "leaderboard"; rows: LeaderboardRow[]; teams: TeamStanding[]; serverNow: number; nextAt: number; upcomingFinal: boolean }
  | {
      type: "podium";
      rows: LeaderboardRow[];
      teams: TeamStanding[];
      awards: Award[];
      words: { word: string; sentence: string; accepted: string[] }[];
      serverNow: number;
      finaleStartsAt: number;
      finaleEndsAt: number;
      questions?: { prompt: string; answer: number; working: string }[];
      knowledge?: { question: string; answer: string; fact: string }[];
      game?: GameId;
      forfeit?: { text: string; names: string[]; playerIds: string[]; teamName?: string } | null;
    }
  | { type: "hint"; firstLetter: string; length: number; round: number }
  | { type: "reaction"; playerId: string; nickname: string; text: string }
  | { type: "pong"; t: number; serverNow: number }
  | { type: "notice"; message: string }
  | { type: "watching"; code: string }
  | { type: "roomGone"; message: string }
  | { type: "removed"; message: string };
