/**
 * The note a turn is about (SDK 1.171, req-945, review of 95f3e3f18): the open note the composer's note chip names —
 * its path, the vault it lies in, and the text he sees. Main decides it as it decides an attachment
 * (`electron/conversation/attachment-gate.ts`, `admitNote`): the vault must be one of the registry, the path one an
 * attachment may name, off the deny list and in no folder closed to the model; then main reads the file, or takes the
 * editor's text the base bound to it (`withLiveNote`; a plugin's text is dropped). What main admitted is what a
 * responder reads and where its vault tools may write. A remote turn carries none (`scopedTurn`).
 *
 * Two notes that are no vault file: an unsaved tab (no `vaultId`, a name an attachment may carry; judged as a new file
 * at that name would be, its text the editor's) and a file opened from outside the vaults (`external`: an absolute
 * path, judged by the deny list by name, its text the editor's; main never reads it and no tool writes it).
 */
import { ATTACHMENT_PATH_MAX } from './attachments';

export interface TurnNote {
  readonly path: string;
  /** The vault it lies in; absent for an unsaved tab or a file outside the vaults. */
  readonly vaultId?: string;
  /** A file opened from outside the vaults (`path` is absolute). */
  readonly external?: true;
  /** The text he sees: the editor's, bound by the base; main's own read once admitted. */
  readonly text?: string;
  /** SDK 1.230: `text` holds changes not saved yet, so the file on disk is older. Set by the base from the editor. */
  readonly edited?: true;
}

const ABSOLUTE = /^([a-zA-Z]:[\\/]|[\\/])/;

/** Whether `path` is an absolute path (a file outside the vaults). */
export function isAbsoluteNotePath(path: string): boolean {
  return ABSOLUTE.test(path);
}

/** A turn's note read from untrusted data (a window's turn): null where it is none. */
export function parseTurnNote(value: unknown): TurnNote | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }
  const item = value as Record<string, unknown>;
  const path = item['path'];
  const vaultId = item['vaultId'];
  const text = item['text'];
  if (typeof path !== 'string' || path.trim() === '' || path.length > ATTACHMENT_PATH_MAX) {
    return null;
  }
  if ((vaultId !== undefined && (typeof vaultId !== 'string' || vaultId === '')) || (text !== undefined && typeof text !== 'string')) {
    return null;
  }
  const external = isAbsoluteNotePath(path);
  if (external && vaultId !== undefined) {
    return null;
  }
  return {
    path,
    ...(typeof vaultId === 'string' ? { vaultId } : {}),
    ...(external ? { external: true as const } : {}),
    ...(typeof text === 'string' ? { text } : {}),
    ...(item['edited'] === true ? { edited: true as const } : {}),
  };
}
