/**
 * One owner's turn of the replay (ADR-0048, req-349; `chat-replay.ts` is the whole builder). Its question, as sent
 * where the engine still holds the message, else rebuilt from the note with the attachments read again.
 *
 * ADR-0141 (review of the one read point, H1): every file an earlier turn carried is judged again at the read point
 * for THIS turn's reader before it is read — a folder put on *Deny* later, *Private* for a reader without the flag,
 * lists that cannot be read. A refused file is never read and stands as one line; its turn is rebuilt instead of
 * replayed as sent (the sent message holds the body), and a quote from a refused file is taken out of the question.
 */
import type { ChatMessage } from '../../../shared/llm';
import { namedOnly, ridesAlong } from '../../../shared/conversation';
import type { ChatNoteTurn, ChatSkillMeta } from './chat-note.js';
import { timeLine } from './time-line.js';

/** Reads one attachment of the owner's turn `turn` (its index in the note) fresh; `null` = missing/unreadable. */
export type AttachmentReader = (path: string, turn: number) => Promise<string | null>;

export interface UserTurnOptions {
  /** User-turn index (in the note) → the message exactly as it was sent. */
  readonly sent?: ReadonlyMap<number, string>;
  /**
   * req-674: the document of this turn — its current text rides the newest message, so a past turn
   * names it in one line instead of re-reading it, and an applied edit of it replays without it.
   */
  readonly documentPath?: string;
  /** ADR-0141: the read point's refusal of a file of turn `turn` for this turn's reader; null when it may be read. */
  readonly closed?: (turn: number, path: string) => string | null;
  /** ADR-0141: whether the file the selection quoted into turn `turn` came from is refused to this turn's reader. */
  readonly quoteClosed?: (turn: number) => boolean;
  /** ADR-0141: whether this turn's reader may read the note a report became; without an answer its place is not named. */
  readonly filedOpen?: (vaultId: string, path: string) => boolean;
  /** ADR-0181: the skills of turn `turn` that are closed to this turn's reader now, or gone. */
  readonly skillsClosed?: (turn: number) => readonly ChatSkillMeta[];
  /** ADR-0141: the tool entries of turn `turn`, by their index, that hold text of a file closed to this turn's reader now, or gone. */
  readonly stepsClosed?: (turn: number) => ReadonlySet<number>;
  /** The name the model reads a file of turn `turn` by in this call; null (or no option): its text is sent again whatever its length. */
  readonly named?: (turn: number, path: string) => string | null;
}

/** The line a quote from a refused file stands as. */
export const QUOTE_LEFT_OUT = '[a quoted selection is left out here: its file is closed to this connection]';

/** What stands in place of a skill's text, and of its name. */
export const SKILL_LEFT_OUT = '[a skill of the owner is left out here: it is closed to this connection, or gone]';

/** What stands in place of what a tool read or changed, and of the names of its files. */
export const FILE_LEFT_OUT = '[what this tool read or changed is left out here: a file of it is closed to this connection, or gone]';

/** The message one owner's turn replays as; a degraded piece (a missing or refused file) adds a line to `warnings`. */
export async function replayUserTurn(
  turn: ChatNoteTurn,
  index: number,
  read: AttachmentReader,
  options: UserTurnOptions & { readonly warnings: string[] },
): Promise<ChatMessage> {
  const quoteClosed = options.quoteClosed?.(index) === true;
  const refusals = turn.attachments.map((attachment) => options.closed?.(index, attachment.path) ?? null);
  const shut = options.skillsClosed?.(index) ?? [];
  const anyClosed = quoteClosed || shut.length > 0 || refusals.some((refusal) => refusal !== null);
  // A message sent with the body of a file now refused is not replayed as sent.
  const sent = anyClosed ? undefined : options.sent?.get(index);
  const time = timeLine(turn.at);
  const text = quoteClosed ? withoutQuote(turn.text) : turn.text;
  let content = sent ?? (time === null ? text : appendLine(time, text));
  const open = (turn.meta.skills ?? []).filter(({ vaultId, path }) => !shut.some((one) => one.vaultId === vaultId && one.path === path));
  if (sent === undefined && open.length > 0) {
    content = appendLine(content, `[the owner put a skill on this message: ${open.map(({ name }) => name).join(', ')}. Its text is not repeated here]`);
  }
  if (shut.length > 0) {
    content = appendLine(content, SKILL_LEFT_OUT);
  }
  if (quoteClosed) {
    content = appendLine(content, QUOTE_LEFT_OUT);
  }
  const lines = sent === undefined ? await fileLines(turn, index, read, { ...options, refused: (at) => refusals[at] !== null }) : new Map<number, string>();
  for (const [at, attachment] of turn.attachments.entries()) {
    const refusal = refusals[at] ?? null;
    if (refusal !== null) {
      options.warnings.push(`attachment closed: ${attachment.path}`);
      content = appendLine(content, `[attachment ${attachment.path} is left out here: ${refusal}]`);
      continue;
    }
    if (attachment.kind === 'image') {
      // Past images degrade to mentions; vision parts ride the current turn only.
      content = appendLine(content, `[image attached: ${attachment.path}]`);
      continue;
    }
    if (sent !== undefined) {
      continue; // already in the sent message
    }
    content = appendLine(content, lines.get(at) ?? '');
  }
  return { role: 'user', content };
}

/** The turn's files as lines, by their place among its attachments: read again, a long one named as in the message then. */
async function fileLines(
  turn: ChatNoteTurn,
  index: number,
  read: AttachmentReader,
  options: UserTurnOptions & { readonly warnings: string[]; readonly refused: (at: number) => boolean },
): Promise<ReadonlyMap<number, string>> {
  const files = turn.attachments.flatMap(({ kind, path }, at) => (kind === 'image' || options.refused(at) ? [] : [{ at, path }]));
  const found: { at: number; path: string; name: string | null; body: string | null }[] = [];
  for (const { at, path } of files.filter((file) => file.path !== options.documentPath)) {
    found.push({ at, path, name: options.named?.(index, path) ?? null, body: await read(path, index) });
  }
  const rides = ridesAlong(found.map(({ name, body }) => (name === null ? null : body)), found.map(({ path }) => path));
  const lines = found.map(({ at, path, name, body }, place): [number, string] => {
    if (body === null) {
      options.warnings.push(`attachment not found: ${path}`);
      return [at, `[attachment ${path} could not be read — it is missing or unreadable]`];
    }
    return [at, name === null || rides[place] === true ? `FILE (${path}):\n${body}` : `FILE (${name}): ${namedOnly(path, body)}`];
  });
  return new Map([...files.filter((file) => file.path === options.documentPath).map(({ at, path }): [number, string] => [at, documentLine(path)]), ...lines]);
}

/** A user turn's text without the quoted selection it opens with (`quoteSelection`: `> ` lines, then a blank line). */
export function withoutQuote(text: string): string {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  let at = 0;
  while (at < lines.length && lines[at]!.startsWith('>')) {
    at++;
  }
  if (at === 0) {
    return text;
  }
  return lines.slice(lines[at] === '' ? at + 1 : at).join('\n');
}

/** A past turn's document, named (req-674): only the newest message has it, by its text or by its name. */
export function documentLine(path: string): string {
  return `DOCUMENT (${path}): [not repeated here: the newest message has it as it is now]`;
}

export function appendLine(text: string, line: string): string {
  return text === '' ? line : `${text}\n\n${line}`;
}
