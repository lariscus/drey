/** What the window and the main process say to each other about a change across notes: Replace, and the rename of a tag. */
import type { DiffRow } from '../text-diff.js';

/** One note: two vaults may hold the same path, so a path alone names none. */
export interface NoteRef {
  readonly vaultId: string;
  readonly path: string;
}

/** A note with the text a change was made for. */
export interface SeenNote extends NoteRef {
  /** `textId` of that text: Replace writes a file only while it still holds that very text. */
  readonly seen?: string;
}

/** The change of one note as the confirmation shows it. */
export interface NoteOp extends SeenNote {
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

/** Which notes a request covers: those it names (all when it names none) minus those it leaves out. */
export function noteFilter(request: { readonly files?: readonly NoteRef[]; readonly exclude?: readonly NoteRef[] }): (note: NoteRef) => boolean {
  const only = request.files === undefined ? null : new Set(request.files.map(noteKey));
  const out = new Set((request.exclude ?? []).map(noteKey));
  return (note) => (only === null || only.has(noteKey(note))) && !out.has(noteKey(note));
}
