/**
 * The files whose text stands in an earlier answer's tool entries (ADR-0141): what the vault's reading and changing
 * tools, the task list and the template tools were given and gave back. Text in, places out; `replay-access.ts` judges
 * them before the entry is sent again. A listing of names alone holds no text of a file and is not asked about.
 */
import type { ChatNoteTurn, ChatToolEntry } from '../shared/chat-note.js';

/** A file as the entry names it. */
export interface ToolFile {
  /** `''`: the entry holds text of a file it does not name, which no one can judge open. */
  readonly path: string;
  /** The id or the name of its vault; absent: the call named none. */
  readonly vault?: string;
  /** `path` is a name in the template library. */
  readonly template?: true;
}

/** One entry of a turn's tools that holds text of files. */
export interface ToolStep {
  /** Its index among the turn's entries. */
  readonly at: number;
  readonly files: readonly ToolFile[];
}

/** The tools that work on the one file their `path` names. */
const ONE_FILE = new Set(['vault_read', 'vault_look', 'vault_comments', 'vault_comment_reply', 'vault_comment_resolve', 'vault_comment_add', 'vault_edit', 'vault_propose', 'vault_write']);
/** Those of them whose arguments hold no text: when they fail, only what the answer says counts. */
const ONLY_READS = new Set(['vault_read', 'vault_look', 'vault_comments', 'template_read']);
const TEMPLATES = new Set(['template_read', 'template_write']);

export function toolSteps(turn: Pick<ChatNoteTurn, 'tool'>): readonly ToolStep[] {
  return turn.tool.flatMap((entry, at) => {
    const files = entry.kind === 'edit' ? (entry.after === undefined ? [] : [{ path: entry.path }]) : entry.kind === 'call' ? filesOf(entry, answerOf(turn.tool, at, entry.id)) : [];
    return files.length === 0 ? [] : [{ at, files }];
  });
}

/** What the call at `at` was answered. */
function answerOf(entries: readonly ChatToolEntry[], at: number, id: string): string {
  const answer = entries.find((entry, place) => place > at && entry.kind === 'result' && entry.id === id);
  return answer?.kind === 'result' ? answer.content : '';
}

function filesOf({ name, arguments: raw }: Extract<ChatToolEntry, { kind: 'call' }>, answer: string): readonly ToolFile[] {
  const args = objectOf(raw);
  const vault = typeof args['vault'] === 'string' && args['vault'] !== '' && args['vault'] !== 'all' ? { vault: args['vault'] } : {};
  if (ONE_FILE.has(name) || TEMPLATES.has(name)) {
    const path = args[TEMPLATES.has(name) ? 'name' : 'path'];
    return withoutText(name, answer) ? [] : [{ path: typeof path === 'string' ? path.trim() : '', ...vault, ...(TEMPLATES.has(name) ? { template: true as const } : {}) }];
  }
  switch (name) {
    case 'vault_search':
      return /^(No |Error:|$)/.test(answer) ? [] : named(headLines(answer), vault);
    case 'vault_list':
      return args['headings'] === true ? headLines(answer).map((line) => ({ path: line, ...vault })) : [];
    case 'tasks_list':
      return answer.split('\n').flatMap(taskFile);
    default:
      return [];
  }
}

/** Whether a failed call holds nothing of its file: there is none, or it was only to be read. A heading that is not there is answered with the others. */
function withoutText(name: string, answer: string): boolean {
  return /^Error: there is no file /.test(answer) || (ONLY_READS.has(name) && answer.startsWith('Error:') && !answer.includes(' Its headings: '));
}

/** The lines with an indented one below them: a search and a listing put a file's name over what they show of it. */
function headLines(answer: string): readonly string[] {
  const lines = answer.split('\n');
  return lines.filter((line, at) => line !== '' && !line.startsWith(' ') && (lines[at + 1] ?? '').startsWith('  '));
}

/** The files a search names: `path`, `path — heading` or `path:line — heading`. */
function named(heads: readonly string[], vault: { readonly vault?: string }): readonly ToolFile[] {
  return heads.length === 0 ? [{ path: '' }] : heads.map((head) => ({ path: /^(.+?\.[a-z0-9]+)(?::\d+)?(?: \u2014 .*)?$/i.exec(head)?.[1] ?? '', ...vault }));
}

/** The note of one task, a JSON line each. */
function taskFile(line: string): readonly ToolFile[] {
  const { path, vaultId } = line.startsWith('{') ? objectOf(line) : {};
  return typeof path === 'string' ? [{ path, ...(typeof vaultId === 'string' ? { vault: vaultId } : {}) }] : [];
}

function objectOf(value: unknown): Record<string, unknown> {
  if (typeof value === 'string') {
    try {
      return objectOf(JSON.parse(value));
    } catch {
      return {};
    }
  }
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
}
