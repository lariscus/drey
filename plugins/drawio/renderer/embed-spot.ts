import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';

type Documents = Pick<DreyPluginApi['documents'], 'active' | 'get' | 'setBuffer'>;

/**
 * Where the embed of a new diagram goes: the note and the place in it, taken before the file is made. Making it takes
 * a moment, and the owner may show another note meanwhile.
 */
export interface EmbedSpot {
  readonly path: string;
  readonly vaultId: string | null;
  /** The note's text at that moment; the place counts only in it. */
  readonly buffer: string;
  readonly from: number;
  readonly to: number;
}

const inVault = (vaultId: string | null): { vaultId: string } | undefined => (vaultId === null ? undefined : { vaultId });

/** The spot in the focused text document of a vault: `range`, else its caret (without one, the end of its text). Null without such a document. */
export function embedSpot(documents: Documents, range?: { readonly from: number; readonly to: number }): EmbedSpot | null {
  const doc = documents.active();
  if (doc === null || doc.kind !== 'text' || doc.path.includes('://')) {
    return null;
  }
  const at = doc.caret ?? doc.buffer.length;
  return { path: doc.path, vaultId: doc.vaultId, buffer: doc.buffer, from: range?.from ?? at, to: range?.to ?? at };
}

/** Whether the note of the spot is still the one the owner types in. */
export function isInFront(documents: Documents, spot: EmbedSpot): boolean {
  const doc = documents.active();
  return doc !== null && doc.path === spot.path && doc.vaultId === spot.vaultId;
}

/** Puts `markdown` into the note behind the one in front. False when its tab is closed or its text is another one. */
export function embedBehind(documents: Documents, spot: EmbedSpot, markdown: string): boolean {
  const { path, vaultId, buffer, from, to } = spot;
  if (documents.get(path, inVault(vaultId))?.buffer !== buffer) {
    return false;
  }
  return documents.setBuffer(path, buffer.slice(0, from) + markdown + buffer.slice(to), inVault(vaultId));
}
