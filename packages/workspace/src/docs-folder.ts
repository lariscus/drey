/**
 * The folder a project's documents go to (req-326, ADR-0104, `specs/ticket-schema/projects.md`):
 * a vault-relative folder the vault tools serve. {@link checkDocsFolder} is the one check of the workspace file's
 * `docs:` and of the folder chosen for a new concept.
 */
import { DEFAULT_CHATS_DIR, isUnderChatsDir } from './chats-folder';
import { segmentProblem } from './note-folders';

/** The folder as vault-relative segments joined by `/`; or the reason it is not one. `chatsDir`: the workspace's chats folder. */
export function checkDocsFolder(raw: string, chatsDir: string = DEFAULT_CHATS_DIR): { readonly ok: true; readonly folder: string } | { readonly ok: false; readonly reason: string } {
  const text = raw.trim().replace(/\\/g, '/');
  if (text === '') {
    return { ok: false, reason: 'the folder is empty' };
  }
  if (text.startsWith('/') || /^[a-zA-Z]:/.test(text)) {
    return { ok: false, reason: 'the folder must be relative to the main folder' };
  }
  const segments = text.split('/').filter((s) => s !== '' && s !== '.');
  if (segments.length === 0) {
    return { ok: false, reason: 'the folder is empty' };
  }
  if (segments.includes('..')) {
    return { ok: false, reason: 'the folder must not leave the main folder (..)' };
  }
  const own = segmentProblem(segments[0]!);
  if (own !== null) {
    return { ok: false, reason: own };
  }
  if (isUnderChatsDir(segments.join('/'), chatsDir)) {
    return { ok: false, reason: `${segments[0]}/ is not served to any vault tool` };
  }
  if (segments.some((s) => s.startsWith('.'))) {
    return { ok: false, reason: 'a dot-folder is not served to any vault tool' };
  }
  return { ok: true, folder: segments.join('/') };
}
