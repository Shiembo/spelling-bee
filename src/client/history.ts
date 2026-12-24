import { MATHS_HISTORY_CAP, WORD_HISTORY_CAP, rememberId, type PlayHistory } from "../shared/history";

const KEY = "hearthbee.history";

function read(): PlayHistory {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "null") as PlayHistory | null;
    if (!raw || !Array.isArray(raw.words) || !Array.isArray(raw.maths)) return { words: [], maths: [] };
    return {
      words: raw.words.filter((id) => typeof id === "string").slice(-WORD_HISTORY_CAP),
      maths: raw.maths.filter((id) => typeof id === "string").slice(-MATHS_HISTORY_CAP),
    };
  } catch {
    return { words: [], maths: [] };
  }
}

function write(history: PlayHistory): void {
  localStorage.setItem(KEY, JSON.stringify(history));
}

export function historyPayload(): PlayHistory {
  return read();
}

export function rememberReveal(reveal: { wordId?: string; mathId?: string; game?: string }): void {
  const history = read();
  if (reveal.game === "maths" && reveal.mathId) history.maths = rememberId(history.maths, reveal.mathId, MATHS_HISTORY_CAP);
  else if (reveal.wordId) history.words = rememberId(history.words, reveal.wordId, WORD_HISTORY_CAP);
  write(history);
}
