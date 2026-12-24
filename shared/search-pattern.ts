/**
 * The regular expression a search was given, compiled the one way Find and `vault_search` both read it: with the `u`
 * flag, so `\p{L}` works, and without it when only that compiles (`foo\-bar`, `a{`). What a match is tried against
 * stays the caller's: Find takes a whole section, `vault_search` one line, for its line numbers.
 */
export type SearchPattern = { readonly ok: true; readonly regex: RegExp } | { readonly ok: false; readonly error: string };

export interface SearchPatternOptions {
  readonly caseSensitive?: boolean;
  /** Every match, for a replace. */
  readonly global?: boolean;
}

export function compileSearchPattern(source: string, options: SearchPatternOptions): SearchPattern {
  const flags = `${options.global === true ? 'g' : ''}${options.caseSensitive === true ? '' : 'i'}`;
  try {
    return { ok: true, regex: new RegExp(source, `${flags}u`) };
  } catch {
    // Not a pattern of Unicode mode; the next try says whether it is one at all.
  }
  try {
    return { ok: true, regex: new RegExp(source, flags) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
