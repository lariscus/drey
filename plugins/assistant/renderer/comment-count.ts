/**
 * What an answer left beside the notes, for the line under it: `reisen.md  2 proposals, 1 question`. Read from the
 * turn's own tool entries, per note in the order the notes were first touched; a call that failed left nothing. Pure.
 */
import type { ChatToolEntry } from '../shared/chat-note.js';

const COMMENT_ADD = 'vault_comment_add';
const PROPOSING: ReadonlySet<string> = new Set(['vault_propose', 'vault_edit', 'vault_write']);
/** The answer of a call whose change waits (`shared/vault-tools/suggest.ts`): how many places it has. */
const WAITS = /It is not written into the note: it waits as one change (?:in (\d+) places|at )/;

export interface LeftBeside {
  /** The note's path as the call named it (vault-relative, maybe `vault:path`). */
  readonly path: string;
  /** Places with another wording. */
  readonly proposals: number;
  /** Comments that offer their answers. */
  readonly questions: number;
  /** Remarks. */
  readonly comments: number;
}

function argumentsOf(args: unknown): Readonly<Record<string, unknown>> {
  try {
    const parsed: unknown = typeof args === 'string' ? JSON.parse(args) : args;
    return parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function leftBy(name: string, args: Readonly<Record<string, unknown>>, answer: string): Partial<LeftBeside> | null {
  if (name === COMMENT_ADD) {
    return Array.isArray(args['wordings']) && args['wordings'].length > 0 ? { questions: 1 } : { comments: 1 };
  }
  const waits = PROPOSING.has(name) ? WAITS.exec(answer) : null;
  return waits === null ? null : { proposals: Number(waits[1] ?? 1) };
}

/** What a turn left, per note; empty when it left nothing. */
export function leftBeside(entries: readonly ChatToolEntry[]): LeftBeside[] {
  const notes = new Map<string, LeftBeside>();
  for (const entry of entries) {
    if (entry.kind !== 'call') {
      continue;
    }
    const args = argumentsOf(entry.arguments);
    const path = typeof args['path'] === 'string' ? args['path'].trim() : '';
    const result = entries.find((other) => other.kind === 'result' && other.id === entry.id);
    if (path === '' || result?.kind !== 'result' || result.content.startsWith('Error')) {
      continue;
    }
    const left = leftBy(entry.name, args, result.content);
    if (left !== null) {
      const { proposals, questions, comments } = notes.get(path) ?? { proposals: 0, questions: 0, comments: 0 };
      notes.set(path, {
        path,
        proposals: proposals + (left.proposals ?? 0),
        questions: questions + (left.questions ?? 0),
        comments: comments + (left.comments ?? 0),
      });
    }
  }
  return [...notes.values()];
}

/** `notes:trips/reisen.md` → `reisen.md`. */
export const fileNameOf = (path: string): string => path.slice(path.lastIndexOf(':') + 1).split('/').pop() ?? path;
