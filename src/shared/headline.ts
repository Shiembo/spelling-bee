export interface HeadlineRow {
  nickname: string;
  score: number;
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export function resultHeadline(rows: HeadlineRow[]): string {
  if (rows.length === 0 || rows.every((row) => row.score === 0)) return "Nobody cracked it this time.";
  const top = rows[0]?.score ?? 0;
  const winners = rows.filter((row) => row.score === top).map((row) => row.nickname);
  if (winners.length === 1) return `${winners[0]} wins.`;
  if (winners.length <= 3) return `${joinNames(winners)} win.`;
  return `${winners.length} players tied.`;
}

export function teamHeadline(teams: { name: string; score: number }[]): string {
  if (teams.length === 0 || teams.every((team) => team.score === 0)) return "Nobody cracked it this time.";
  const top = teams[0]?.score ?? 0;
  const winners = teams.filter((team) => team.score === top).map((team) => team.name);
  if (winners.length === 1) return `${winners[0]} win.`;
  if (winners.length <= 3) return `${joinNames(winners)} win.`;
  return `${winners.length} teams tied.`;
}
