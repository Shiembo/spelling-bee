export function hintHtml(options: { available: boolean; hint: { firstLetter: string; length: number } | null; waiting: boolean }): string {
  if (options.waiting) return "";
  if (options.hint) {
    return `<p class="hint-note" data-testid="hint">Starts with ${options.hint.firstLetter} · ${options.hint.length} letters. This word scores half.</p>`;
  }
  if (!options.available) return "";
  return `<button class="secondary hint-button" id="hint" type="button">Use your hint</button>`;
}
