/** A passage a model quotes, found in the note, and a text cut to one line for an answer. */

export function oneLine(text: string, max = 160): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/** Where `quote` stands in `note`: its one occurrence, else why not (whitespace runs match any whitespace). */
export function findQuote(note: string, quote: string): { from: number; to: number } | string {
  const pattern = new RegExp(quote.trim().split(/\s+/u).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'gu');
  const hits = [...note.matchAll(pattern)];
  if (hits.length === 0) {
    return 'is not in the note — copy the passage exactly as vault_read shows it';
  }
  if (hits.length > 1) {
    return `stands ${hits.length} times in the note — quote more of it so it names one place`;
  }
  const from = hits[0]!.index;
  return { from, to: from + hits[0]![0].length };
}
