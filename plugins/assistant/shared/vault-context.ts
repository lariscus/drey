/**
 * What an older turn of a chat note was given by the Vault chip (ADR-0072): its citations, kept in the turn's
 * ```drey-context fence, and the one compact line replay puts in their place (the section text never replays). The
 * chip and its section search were removed (owner, 2026-12-20): a model reads the vaults through its tools, so no new
 * turn carries citations; old chat notes still show and replay theirs.
 */

/** The persisted per-turn citation (the ```drey-context fence entry). */
export interface ContextCite {
  /** The vault's display name; absent on notes written before it existed. */
  vault?: string;
  path: string;
  heading: string;
  line: number;
}

/** One compact replay line listing what an older turn was given (text is NOT replayed). */
export function compactContextLine(cites: readonly ContextCite[]): string {
  if (cites.length === 0) {
    return '';
  }
  const list = cites
    .map((cite) => `${cite.vault !== undefined ? `${cite.vault} · ` : ''}${cite.path} — ${cite.heading}`)
    .join('; ');
  return `[Vault context used for this answer: ${list}]`;
}
