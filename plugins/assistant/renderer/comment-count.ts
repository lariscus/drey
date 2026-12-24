/**
 * req-582 (board stage2-pia-panel, A): after a review Pia answers in one sentence, and the
 * transcript says under it how many comments she left — `3 comments on Export concept`. The
 * count is read from the turn's own tool entries: every `vault_comment_add` call whose result
 * is not an `Error:`, per note, in the order the notes were first commented on. Pure.
 */
import type { ChatToolEntry } from '../shared/chat-note.js';

export const COMMENT_ADD_TOOL = 'vault_comment_add';

export interface CommentsLeft {
  /** The note's path as the call named it (vault-relative, maybe `vault:path`). */
  readonly path: string;
  readonly count: number;
}

function pathOf(args: unknown): string | null {
  let parsed: unknown = args;
  if (typeof args === 'string') {
    try {
      parsed = JSON.parse(args);
    } catch {
      return null;
    }
  }
  const path = parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, unknown>)['path'] : undefined;
  return typeof path === 'string' && path.trim() !== '' ? path.trim() : null;
}

/** The comments a turn left, per note; empty when it left none. */
export function commentsLeft(entries: readonly ChatToolEntry[]): CommentsLeft[] {
  const counts = new Map<string, number>();
  for (const entry of entries) {
    if (entry.kind !== 'call' || entry.name !== COMMENT_ADD_TOOL) {
      continue;
    }
    const result = entries.find((other) => other.kind === 'result' && other.id === entry.id);
    const path = pathOf(entry.arguments);
    if (path === null || result?.kind !== 'result' || result.content.startsWith('Error')) {
      continue;
    }
    counts.set(path, (counts.get(path) ?? 0) + 1);
  }
  return [...counts].map(([path, count]) => ({ path, count }));
}

/** `concepts/Export concept.md` → `Export concept` (a `vault:` prefix dropped too). */
export function noteTitleOf(path: string): string {
  const name = path.slice(path.lastIndexOf(':') + 1).split('/').pop() ?? path;
  return name.replace(/\.md$/i, '');
}
