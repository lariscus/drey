/**
 * The workspace's chats folder (req-599): where the assistant's conversation
 * notes live inside the main folder. `chats: <folder>` in the definition,
 * absent = {@link DEFAULT_CHATS_DIR}. Pure: the parser, the Settings edit, the
 * base's predicates and the engine's refusals all read a folder through
 * {@link normalizeChatsDir}, so `6 - Ressources\AI Chats` and
 * `/6 - Ressources/AI Chats/` are the same folder everywhere.
 */

import { readMainFolderPath } from './note-folders';

/** The folder chat notes go to when the definition names none (ADR-0048). */
export const DEFAULT_CHATS_DIR = 'chats';

/** A normalized folder, or why the written one cannot be the chats folder. */
export type ChatsDirReading = { readonly ok: true; readonly folder: string } | { readonly ok: false; readonly problem: string };

/**
 * Reads a written chats folder through the note folders' rules
 * (`readMainFolderPath`, req-600). Empty means the default.
 */
export function readChatsDir(written: string): ChatsDirReading {
  const reading = readMainFolderPath('chats', written);
  if (reading.ok && reading.folder === '') {
    return { ok: true, folder: DEFAULT_CHATS_DIR };
  }
  return reading;
}

/** The folder a written value means: the normalized folder, or the default when it is refused. */
export function normalizeChatsDir(written: string | undefined): string {
  const reading = readChatsDir(written ?? '');
  return reading.ok ? reading.folder : DEFAULT_CHATS_DIR;
}

/**
 * True when `path` (vault-relative, `/`-separated) is the chats folder or lies
 * below it. Case-insensitive, on segment boundaries: Windows paths.
 */
export function isUnderChatsDir(path: string, chatsDir: string): boolean {
  const folder = normalizeChatsDir(chatsDir).toLowerCase();
  const probe = path.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  return probe === folder || probe.startsWith(`${folder}/`);
}
