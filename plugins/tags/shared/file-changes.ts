/** What the two halves of the plugin say to each other about a change across notes. */
import type { DiffRow } from '../../../shared/text-diff.js';

/** One note: two vaults may hold the same path, so a path alone names none. */
export interface NoteRef {
  readonly vaultId: string;
  readonly path: string;
}

/** The change of one note as the confirmation shows it. */
export interface NoteOp extends NoteRef {
  readonly occurrences: number;
  readonly diff: readonly DiffRow[];
}

/** What a confirmed change did with each note it was confirmed for. */
export interface ApplyResult {
  readonly applied: readonly (NoteRef & { readonly occurrences: number })[];
  /** Not changed: the text no longer matches, or the note could not be read or written. */
  readonly skipped: readonly NoteRef[];
  /** Changed in the open tab, but the tab was not saved. */
  readonly unsaved?: readonly NoteRef[];
  readonly error?: string;
}

/** One note's new text (LF) with its count, or null when nothing in it matches. */
export type NotePatch = (content: string, path: string) => { readonly after: string; readonly occurrences: number } | null;

export function noteKey(note: NoteRef): string {
  return `${note.vaultId} ${note.path}`;
}
