import { MATHS_HISTORY_CAP, WORD_HISTORY_CAP, rememberId, type PlayHistory } from "../shared/history";
import { readStored, writeStored } from "./storage";

const KEY = "whizzlebee.history";
const LEGACY = "hearthbee.history";

function read(): PlayHistory {
  try {
    const raw = JSON.parse(readStored(KEY, LEGACY) || "null") as PlayHistory | null;
    if (!raw || !Array.isArray(raw.words) || !Array.isArray(raw.maths)) return { words: [], maths: [], knowledge: [] };
    return {
      words: raw.words.filter((id) => typeof id === "string").slice(-WORD_HISTORY_CAP),
      maths: raw.maths.filter((id) => typeof id === "string").slice(-MATHS_HISTORY_CAP),
      knowledge: Array.isArray(raw.knowledge) ? raw.knowledge.filter((id) => typeof id === "string").slice(-MATHS_HISTORY_CAP) : [],
    };
  } catch {
    return { words: [], maths: [], knowledge: [] };
  }
}

function write(history: PlayHistory): void {
  writeStored(KEY, JSON.stringify(history));
}

export function historyPayload(): PlayHistory {
  return read();
}

export function rememberReveal(reveal: { wordId?: string; mathId?: string; knowledgeId?: string; game?: string }): void {
  const history = read();
  if (reveal.game === "knowledge" && reveal.knowledgeId) history.knowledge = rememberId(history.knowledge, reveal.knowledgeId, MATHS_HISTORY_CAP);
  else if (reveal.game === "maths" && reveal.mathId) history.maths = rememberId(history.maths, reveal.mathId, MATHS_HISTORY_CAP);
  else if (reveal.wordId) history.words = rememberId(history.words, reveal.wordId, WORD_HISTORY_CAP);
  write(history);
}
