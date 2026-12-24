/** Flip to "plain" in January. Christmas dressing stays off the words and buttons. */
export const SEASON: "christmas" | "plain" = "christmas";

export function christmasOn(): boolean {
  return SEASON === "christmas";
}
