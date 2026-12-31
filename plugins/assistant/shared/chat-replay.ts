/**
 * The replay builder (ADR-0048): a chat note is the conversation's source
 * of truth, so a follow-up sends the FULL persisted history — that is the
 * bug-10(b) resolution. Tool calls/results stored as `drey-tool` entries
 * replay as real `assistant(tool_calls)` / `tool` message pairs, and an
 * applied edit replays with its document so the model knows what it
 * changed. The one exception is the synthetic post-hoc task pair of older chats (57b/57c):
 * the model never made that call, so it replays as a text note after the
 * answer instead of a `tool_calls`/`tool` pair. Providers with `sessions`
 * capability (claude-code `--resume`) skip all of this and send only the
 * new turn — that decision lives in `main/chat-engine.ts`; this module is
 * the pure full-replay half.
 *
 * req-349 — what a past user turn replays as, so the history does not
 * change from turn to turn (the prompt cache keys on an identical prefix):
 * `options.sent` holds the message of a turn exactly as it was sent
 * (the session state of the engine), and that is what replays. Where the
 * engine has none (the app was restarted), the turn is rebuilt from the
 * note: its question, with the attachments re-read as before. An applied edit replays as its
 * tool calls and the turn's summary; the document after it is not replayed
 * where the turn made tool calls.
 *
 * Attachment BODIES are never persisted in the note (paths are): the
 * injected reader re-reads them fresh at send time, and a vanished file
 * becomes an inline warning line, not a failure. Images from PAST turns
 * degrade to path mentions — vision content parts ride only the current
 * turn (the engine wires those through `options.attachments`).
 */
import { cutText, type ChatMessage, type ChatToolCall } from '../../../shared/llm';
import {
  type ChatNewsMeta,
  newsSaid,
  ChatNoteTurn,
  ChatSkillMeta,
  EDIT_PROPOSAL_MARKER,
  ChatToolEntry,
} from './chat-note.js';
import { nameKey } from '../../../shared/skills';
import { thingNamed, wordsFrom } from './told-words.js';
import { BACK_NOTE, reportsAt, reportsText } from './own-answer.js';
import { compactContextLine } from './vault-context.js';
import { appendLine, FILE_LEFT_OUT, replayUserTurn, SKILL_LEFT_OUT, type AttachmentReader, type UserTurnOptions } from './replay-user-turn.js';

/** The assistant's task lookup tool (`TASKS_LIST_TOOL_NAME` in `main/tasks-tool.ts`). */
const TASKS_LIST_NAME = 'tasks_list';

/** The tool that gives the text of a skill (`SKILL_READ_TOOL` in `main/turn-skills.ts`). */
const SKILL_READ_NAME = 'owner_skill_read';

/** The id prefix of a task list the app put under an answer by itself, as older chats hold it. */
const POSTHOC_ID_PREFIX = 'tasks-posthoc-';

/**
 * Whether a persisted `call` entry is the synthetic post-hoc task block
 * (57b/57c): the app showed the user a task list the MODEL never asked a
 * tool for. Replaying it as a call would teach the model it made a call
 * it did not make — so the pair replays as a text note instead. Both
 * markers count (the id prefix, `posthoc: true` in the
 * arguments), whichever survived the note round-trip.
 */
function isPosthocTasksCall(entry: Extract<ChatToolEntry, { kind: 'call' }>): boolean {
  if (entry.name !== TASKS_LIST_NAME) {
    return false;
  }
  if (entry.id.startsWith(POSTHOC_ID_PREFIX)) {
    return true;
  }
  const args: unknown =
    typeof entry.arguments === 'string' ? safelyParseJson(entry.arguments) : entry.arguments;
  return args !== null && typeof args === 'object' && (args as { posthoc?: unknown }).posthoc === true;
}

function safelyParseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

/**
 * The text note a post-hoc pair replays as: what the user was shown,
 * after the answer it followed, cut like a replayed tool result of a model
 * whose window is not known: nothing clears it later.
 */
function posthocNote(records: string): string {
  return `[After your answer, the app showed the owner this task list; you did not call a tool for it: ${replayedResult(records)}]`;
}

/** What the model knows of a report it handed over: its text while it waits, then only where the owner put it. A kept one is in the answer. */
function reportNote(entry: ChatToolEntry, open: UserTurnOptions['filedOpen']): string[] {
  if (entry.kind !== 'report' || entry.state === 'kept') {
    return [];
  }
  if (entry.state === 'filed' && open?.(entry.vault, entry.path) !== true) {
    // ADR-0141: a place this reader may not see is not named, nor is the note's title.
    return ['[The owner filed this as a note in a folder that is closed to you.]'];
  }
  return entry.state === 'filed'
    ? [`[The owner filed this as the note ${entry.path}. Read it there before you say what it holds or change it.]`]
    : [`[The report you handed over waits under this answer; the owner has not said yet where it goes, so it is no note. Its text:\n${entry.text ?? ''}\n]`];
}

/** What the model knows of a call that waited for the owner's click. */
function cardNote(entry: ChatToolEntry, closed: boolean, whole: boolean): string[] {
  if (entry.kind !== 'card') {
    return [];
  }
  const { tool } = entry.ask;
  switch (entry.state) {
    case 'open':
      return [`[The card of ${tool} waits under this answer; the owner has not pressed it, so it has not run.]`];
    case 'declined':
      return [`[The owner discarded the card of ${tool}, so it did not run.]`];
    case 'running':
    case 'unsure':
      return [`[The owner pressed the card of ${tool}, and no answer of it is here. It may have been done: look before you say so, and do not call it again without asking him.]`];
    default: {
      const answer = closed ? FILE_LEFT_OUT : whole ? (entry.answer ?? '') : replayedResult(entry.answer ?? '');
      return [`[The owner pressed the card of ${tool}. It ran and answered:\n${answer}\n]`];
    }
  }
}

/** What the model knows of a line of its memory whose state its own call does not tell. */
function memoryNote(entry: ChatToolEntry): string[] {
  if (entry.kind !== 'memory') {
    return [];
  }
  const what = `"${entry.text ?? entry.old?.text ?? ''}"`;
  const goes = entry.text === undefined;
  switch (entry.state) {
    case 'open':
      if (entry.change !== undefined) {
        return [`[You remember ${what} and "${entry.old?.text ?? ''}". The card that asks whether the first replaces the second waits under this answer; the owner has not pressed it.]`];
      }
      return [`[The card that asks whether to ${goes ? 'forget' : 'keep'} ${what} waits under this answer; the owner has not pressed it.]`];
    case 'declined':
      return [`[The owner discarded the card, so ${what} was not ${goes ? 'forgotten' : 'kept'}.]`];
    case 'undone':
      return [goes ? `[The owner took that back: you remember ${what} again.]` : `[The owner took ${what} out of your memory again${entry.old === undefined ? '' : `; "${entry.old.text}" holds as before`}. Do not keep it again unless he asks.]`];
    case 'kept':
      return entry.pressed === true ? [`[The owner pressed the card: ${what} is ${goes ? 'forgotten' : 'in your memory'}.]`] : [];
  }
}

export interface ReplayResult {
  messages: ChatMessage[];
  /** Human-readable lines about degraded pieces (missing attachments). */
  warnings: string[];
}

export type { AttachmentReader } from './replay-user-turn.js';

/** What the replay takes besides the turns (the owner's turns' half: `replay-user-turn.ts`). */
export interface ReplayOptions extends UserTurnOptions {
  /** The model's window is known, so old results are cleared only once it fills up; until then each goes back whole, as it stood in its answer. */
  readonly wholeResults?: boolean;
}

export async function buildReplayMessages(
  turns: readonly ChatNoteTurn[],
  readAttachment: AttachmentReader,
  options: ReplayOptions = {},
): Promise<ReplayResult> {
  const messages: ChatMessage[] = [];
  const warnings: string[] = [];

  // A trailing user turn with no answer is a failed/crashed generation —
  // replaying it would make the model answer the same question twice.
  let end = turns.length;
  while (end > 0 && turns[end - 1].role === 'user') {
    end--;
  }

  for (const [index, turn] of turns.slice(0, end).entries()) {
    if (turn.role === 'user') {
      messages.push(await replayUserTurn(turn, index, readAttachment, { ...options, warnings }));
      continue;
    }
    const closedAt = options.stepsClosed?.(index) ?? new Set<number>();
    replayAssistantTurn(turn, messages, { ...options, closedAt, leftOut: leftOutCalls(turn, options.skillsClosed?.(index) ?? [], closedAt) });
  }

  return { messages, warnings };
}

/**
 * The calls of a turn that asked for a skill closed to this turn's reader (ADR-0181), by their ids: their name and text
 * are not sent again. While one of the turn's skills is closed, only a call that names an open one is taken for that.
 */
function closedSkillCalls(turn: ChatNoteTurn, closed: readonly ChatSkillMeta[]): ReadonlySet<string> {
  const open = new Set((turn.meta.skills ?? []).filter((skill) => !closed.some(({ vaultId, path }) => vaultId === skill.vaultId && path === skill.path)).map(({ name }) => nameKey(name)));
  const asked = (args: unknown): string => {
    const name = ((typeof args === 'string' ? safelyParseJson(args) : args) as { name?: unknown } | null)?.name;
    return typeof name === 'string' ? nameKey(name) : '';
  };
  return new Set(closed.length === 0 ? [] : turn.tool.flatMap((entry) => (entry.kind === 'call' && entry.name === SKILL_READ_NAME && !open.has(asked(entry.arguments)) ? [entry.id] : [])));
}

/** What stands in place of the answers that are left out of a turn, by the ids of their calls. */
function leftOutCalls(turn: ChatNoteTurn, skills: readonly ChatSkillMeta[], closedAt: ReadonlySet<number>): ReadonlyMap<string, string> {
  const files = turn.tool.flatMap((entry, at): [string, string][] => (entry.kind === 'call' && closedAt.has(at) ? [[entry.id, FILE_LEFT_OUT]] : []));
  return new Map([...files, ...[...closedSkillCalls(turn, skills)].map((id): [string, string] => [id, SKILL_LEFT_OUT])]);
}

interface AssistantTurnOptions extends ReplayOptions {
  /** The entries of the turn that hold text of a closed file. */
  readonly closedAt: ReadonlySet<number>;
  readonly leftOut: ReadonlyMap<string, string>;
}

const STANDS: Readonly<Record<ChatNewsMeta['why'], string>> = { waits: 'waits for the owner', broken: 'is broken', done: 'has the answer the owner asked for' };

/** What the app put into the chat by itself: why it stands there though nobody asked, with the words of others fenced, and then its own words as hers. */
function replayNews({ text, meta }: ChatNoteTurn): ChatMessage[] {
  const news = meta.news ?? [];
  const said = newsSaid(text, news.length);
  const told = said.length === news.length;
  const things = news.map(({ ability, id, why, closed, foreign = [] }, at) => `- ${thingNamed(ability, closed === true ? null : id)} ${STANDS[why]}${told && foreign.length > 0 ? `: ${wordsFrom(said[at]!, foreign)}` : ''}`);
  const others = told ? [] : [...new Set(news.flatMap(({ foreign }) => foreign ?? []))];
  const own = told ? said.filter((_, at) => (news[at]?.foreign ?? []).length === 0) : others.length === 0 ? said : [];
  const note = ['Not from the owner: the app reported this by itself and told him in the chat. Nothing was started.', ...things, ...(others.length === 0 ? [] : [wordsFrom(said.join('\n\n'), others)])];
  return [{ role: 'user', content: note.join('\n') }, { role: 'assistant', content: own.length === 0 ? 'I told the owner.' : own.join('\n\n') }];
}

/** Maps one persisted assistant turn onto messages, in the provider loop's order. */
function replayAssistantTurn(turn: ChatNoteTurn, out: ChatMessage[], { documentPath, filedOpen, closedAt, leftOut, wholeResults }: AssistantTurnOptions): void {
  if (turn.meta.news !== undefined) {
    out.push(...replayNews(turn));
    return;
  }
  const ownReports = reportsAt(turn);
  if (turn.meta.back !== undefined) {
    const said = reportsText(turn.tool, (at) => (closedAt.has(at) ? FILE_LEFT_OUT : null), (content) => (wholeResults === true ? content : replayedResult(content)));
    out.push({ role: 'user', content: said === '' ? BACK_NOTE : `${BACK_NOTE}\n\n${said}` });
  }
  if (turn.tool.length === ownReports.size) {
    if (turn.text !== '') {
      out.push({ role: 'assistant', content: withContextLine(turn.text, turn) });
    } else if (turn.context.length > 0) {
      out.push({ role: 'assistant', content: compactContextLine(turn.context) });
    }
    return;
  }

  const reports = turn.tool.flatMap((entry, at) => [...reportNote(entry, filedOpen), ...cardNote(entry, closedAt.has(at), wholeResults === true), ...memoryNote(entry)]);
  const madeToolCalls = turn.tool.some((entry, at) => entry.kind === 'call' && !ownReports.has(at));
  let pendingCalls: ChatToolCall[] = [];
  const flushCalls = (): void => {
    if (pendingCalls.length > 0) {
      out.push({ role: 'assistant', content: null, tool_calls: pendingCalls });
      pendingCalls = [];
    }
  };

  // The synthetic post-hoc task pair (57b/57c): its call never happened,
  // so it must not replay as one — the result becomes a text note after
  // the answer instead. The pair is dropped from the tool replay
  // TOGETHER: a `tool` message whose `tool_call_id` has no call is a
  // 400 on strict endpoints.
  const posthocResults: string[] = [];
  let pendingPosthocId: string | null = null;

  for (const [at, entry] of turn.tool.entries()) {
    if (ownReports.has(at)) {
      continue;
    }
    switch (entry.kind) {
      case 'call':
        if (isPosthocTasksCall(entry)) {
          pendingPosthocId = entry.id;
          continue;
        }
        pendingCalls.push({
          id: entry.id,
          type: 'function',
          function: { name: entry.name, arguments: leftOut.has(entry.id) ? '{}' : stringifyArguments(entry.arguments) },
        });
        break;
      case 'result':
        if (pendingPosthocId !== null && entry.id === pendingPosthocId) {
          posthocResults.push(leftOut.get(entry.id) ?? entry.content);
          pendingPosthocId = null;
          continue;
        }
        flushCalls();
        out.push({ role: 'tool', tool_call_id: entry.id, content: leftOut.get(entry.id) ?? (wholeResults === true ? entry.content : replayedResult(entry.content)) });
        break;
      case 'edit':
        flushCalls();
        out.push({ role: 'assistant', content: closedAt.has(at) ? FILE_LEFT_OUT : editText(entry, madeToolCalls || entry.path === documentPath) });
        break;
    }
  }
  flushCalls();

  const notes = [...posthocResults.map(posthocNote), ...reports];
  const posthoc = notes.length > 0 ? notes.join('\n\n') : null;

  // The turn's text after the tool sequence is the model's answer — unless
  // it is the edit-proposal stand-in, which the edit entries already carry.
  if (turn.text !== '' && !turn.text.startsWith(EDIT_PROPOSAL_MARKER)) {
    const answer = withContextLine(turn.text, turn);
    out.push({ role: 'assistant', content: posthoc !== null ? appendLine(answer, posthoc) : answer });
  } else if (turn.text === '' && turn.context.length > 0) {
    // A retrieval-only turn (no answer text survived): the citation line
    // still tells the model what it saw.
    const line = compactContextLine(turn.context);
    out.push({ role: 'assistant', content: posthoc !== null ? appendLine(line, posthoc) : line });
  } else if (posthoc !== null) {
    out.push({ role: 'assistant', content: posthoc });
  }
}

/** What a tool result of an earlier turn may take up in the replay where the model's window is not known. */
export const REPLAY_RESULT_MAX_CHARS = 2000;

/**
 * A tool result of an EARLIER turn, as a model whose window is not known sees it again (ADR-0198). The note keeps
 * every result in full; nobody could say when all of them together are too much. The cut says how to get the rest.
 */
function replayedResult(content: string): string {
  if (content.length <= REPLAY_RESULT_MAX_CHARS) {
    return content;
  }
  return `${cutText(content, REPLAY_RESULT_MAX_CHARS)}\n[… shortened in the history: ${content.length - REPLAY_RESULT_MAX_CHARS} more characters — call the tool again if you need them]`;
}

/**
 * Older turns' retrieved sections are NOT replayed as text — that would
 * grow every follow-up (the small-model budget). One compact line names
 * what was consulted instead (ADR-0055).
 */
function withContextLine(text: string, turn: ChatNoteTurn): string {
  if (turn.context.length === 0) {
    return text;
  }
  return `${text}\n\n${compactContextLine(turn.context)}`;
}

/**
 * `[Applied change to <path>]`, plus the document when it is the only record of the change — a
 * whole-document reply with no tool calls. Where the turn made tool calls the calls say what changed,
 * and the document after the edit is never replayed (req-349: it would ride every later turn).
 */
function editText(entry: Extract<ChatToolEntry, { kind: 'edit' }>, madeToolCalls: boolean): string {
  if (entry.applied && entry.after !== undefined && !madeToolCalls) {
    return `[Applied change to ${entry.path}]\n${entry.after}`;
  }
  if (entry.applied) {
    return `[Applied change to ${entry.path}]`;
  }
  return `[A proposed change to ${entry.path} was discarded by the owner]`;
}

/** Persisted arguments keep their parsed form when it parsed — stringified back here. */
function stringifyArguments(arguments_: unknown): string {
  if (typeof arguments_ === 'string') {
    return arguments_;
  }
  try {
    return JSON.stringify(arguments_ ?? {});
  } catch {
    return '{}';
  }
}
