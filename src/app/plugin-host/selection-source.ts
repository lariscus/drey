/**
 * What the base's selection provider names for a selection (milestone 937): the file it lies in
 * as main judges it (`AttachmentGate.admitSelection`) — a vault file by its path and vault (M1), a tab that was never
 * saved with the window's mark (M3, review round 4), and a file opened from outside the vaults ("Open with", ADR-0054)
 * by its absolute path, which main judges by the read deny list (fourth review of round 4) — never by its
 * `external://` tab key, which names no file main could judge.
 */
import type { EditorView } from '@codemirror/view';
import type { PluginSelection } from '../../../shared/plugin-api/renderer';
import { pathOfKey, vaultIdOfKey } from '../services/open-doc';

/** The selected text of an editor surface; null without a surface or with only a caret. One answer for asking and for the event. */
export function selectedIn(view: EditorView | null): PluginSelection | null {
  const range = view?.state.selection.main;
  return view === null || range === undefined || range.empty ? null : { from: range.from, to: range.to, text: view.state.sliceDoc(range.from, range.to) };
}

/** Where the caret stands in an editor surface. */
export function caretOf(view: EditorView | null): number | null {
  return view?.state.selection.main.head ?? null;
}

/** The parts of the tab the source reads. */
export interface SelectionDoc {
  readonly vaultId: string | null;
  readonly path: string;
  readonly existsOnDisk: boolean;
  readonly external?: boolean;
}

/** The selection's source for the tab `key` (null: none) showing `doc`. */
export function selectionSourceOf(
  key: string | null,
  text: string,
  doc: SelectionDoc | null,
): { readonly path: string | null; readonly text: string; readonly vaultId?: string; readonly unsaved?: true } {
  if (key === null) {
    return { path: null, text };
  }
  const vaultId = vaultIdOfKey(key);
  if (vaultId !== null) {
    return { path: pathOfKey(key), text, vaultId };
  }
  if (doc?.external === true) {
    return { path: doc.path, text };
  }
  const unsaved = doc !== null && doc.vaultId === null && !doc.existsOnDisk ? { unsaved: true as const } : {};
  return { path: pathOfKey(key), text, ...unsaved };
}
