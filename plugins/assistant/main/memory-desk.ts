/**
 * What one answer does with Pia's memory (ADR-0208). The model says what it wants to keep; the program decides how: a
 * sentence the owner himself wrote in this chat is kept at once, word for word. In other words, or after a text from
 * others, it waits on a card, for such a text can tell the model what to keep. Nothing is replaced or forgotten without
 * his click: a correction is kept beside the old line, and the card asks.
 */
import type { MemoryAbout, MemoryLine, MemoryReader, PluginMemory } from '../../../shared/plugin-api';
import { MEMORY_BODY_MAX, MEMORY_DIR } from '../../../packages/workspace/src/memory/memory-entry';
import { saidByOwner } from '../../../packages/workspace/src/memory/own-words/own-words';
import { OWNER_LINE_MAX } from '../../../packages/workspace/src/memory/stores/owner-line';
import type { ChatMemoryEntry } from '../shared/chat-note.js';
import { FORGET_TOOL, MEMORY_SEARCH_TOOL, REMEMBER_TOOL } from './memory-tools.js';

export interface MemoryDeskDeps {
  readonly memory: PluginMemory;
  readonly reader: MemoryReader;
  /** What the owner typed in this chat, a text for each message, oldest first (`own-words-turn.ts`). */
  readonly messages: () => readonly string[];
  /** The chat read something private. */
  readonly private: () => boolean;
  /** Records that it does now; rejects where that cannot be written. */
  readonly notePrivate: () => Promise<void>;
  /** Where text from others in this chat came from. */
  readonly foreign: () => readonly string[];
  /** The call gave text of a project's memory folder: the entry says where it lies, so a later turn judges it again. */
  readonly workedIn: (vaultId: string, folders: readonly string[]) => void;
  /** Makes the ids of this answer's lines its own in the chat. */
  readonly turn: string;
}

const FOUND_CHARS = 12_000;

const line = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');
const shown = ({ id, text, title, date }: MemoryLine): string => `[${id}] ${date === '' ? '' : `${date}: `}${text.includes(title.replace(/…$/, '')) ? text : `${title}\n${text}`}`;

/** The old line on a card. */
const asks = ({ id, text, private: hidden }: MemoryLine): Pick<ChatMemoryEntry, 'old' | 'private'> => ({ old: { id, text }, ...(hidden ? { private: true } : {}) });

/** A line that was kept, without the card's question about the old one. */
const keptOf = ({ old: _old, project: _project, ...row }: ChatMemoryEntry): ChatMemoryEntry => ({ ...row, state: 'kept' });

function argsOf(argsJson: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(argsJson);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export class MemoryDesk {
  private readonly lines: ChatMemoryEntry[] = [];

  constructor(private readonly deps: MemoryDeskDeps) {}

  /** The lines the chat's note keeps. */
  entries(): readonly ChatMemoryEntry[] {
    return this.lines;
  }

  /** The answer was stopped: what waited for his click goes. What is kept already stays, with its Undo. */
  stopped(): void {
    const left = this.lines.filter(({ state, change }) => state !== 'open' || change !== undefined);
    this.lines.splice(0, this.lines.length, ...left.map((one) => (one.state === 'open' ? keptOf(one) : one)));
  }

  /** One call; the answer the model reads. A call that was given up makes no card. */
  async run(name: string, argsJson: string, signal?: AbortSignal): Promise<string> {
    signal?.throwIfAborted();
    const args = argsOf(argsJson);
    switch (name) {
      case MEMORY_SEARCH_TOOL:
        return this.search(line(args['query']));
      case REMEMBER_TOOL:
        return this.remember(line(args['text']), args['about'] === 'project' ? 'project' : 'owner', line(args['replaces']), signal);
      case FORGET_TOOL:
        return this.forget(line(args['line']), signal);
      default:
        return Promise.resolve(`Error: there is no tool "${name}" in this call.`);
    }
  }

  private async search(query: string): Promise<string> {
    const found = await this.deps.memory.search(query, this.deps.reader);
    if (found.length === 0) {
      return 'Nothing you remember holds these words. Try others for the same thing, or say that you do not know it.';
    }
    let size = 0;
    const end = found.findIndex((one) => (size += one.text.length + one.title.length) > FOUND_CHARS);
    const [texts, rest] = end < 0 ? [found, []] : [found.slice(0, end), found.slice(end)];
    await this.gives(found);
    return [...texts.map(shown), ...(rest.length === 0 ? [] : [`More, by title:\n${rest.map(({ id, title }) => `[${id}] ${title}`).join('\n')}`])].join('\n\n');
  }

  private async remember(text: string, about: MemoryAbout, named: string, signal: AbortSignal | undefined): Promise<string> {
    if (text === '') {
      return 'Error: `text` is missing: pass his sentence.';
    }
    const max = about === 'owner' ? OWNER_LINE_MAX : MEMORY_BODY_MAX;
    const said = saidByOwner(this.deps.messages(), text, max);
    const words = said.ok ? said.statement : text;
    if (words.length > max) {
      return `Error: a line has at most ${max} characters. Call again with the one sentence that matters.`;
    }
    const { replaced: old, near } = await this.deps.memory.older(words, named, this.deps.reader);
    signal?.throwIfAborted();
    if (said.ok && this.deps.foreign().length === 0) {
      return old === null ? this.keep(words, about, near) : this.keepBeside(words, about, old);
    }
    if (about === 'project' && this.deps.reader.project === null) {
      return 'Error: no project is open, so there is no project memory. Keep it about the owner when it is about him.';
    }
    if (old !== null) {
      await this.gives([old]);
    }
    signal?.throwIfAborted();
    this.put({ state: 'open', about, text: words, words: said.ok ? 'said' : 'confirmed', ...(old === null ? {} : asks(old)), ...this.project() });
    return `This waits on a card under your answer until the owner decides: ${said.ok ? 'a text from others was read in this chat' : 'it is not a sentence he wrote himself'}. It is not in your memory yet.`;
  }

  private async keep(text: string, about: MemoryAbout, near: readonly MemoryLine[]): Promise<string> {
    const reply = await this.deps.memory.keep({ text, about, words: 'said', private: this.deps.private() }, this.deps.reader);
    if (!reply.ok) {
      return `Error: it was not kept: ${reply.error}. Tell the owner.`;
    }
    if (reply.already) {
      return 'You remember this already. Follow it; there is nothing new to keep.';
    }
    await this.gives([reply.line, ...near]);
    this.put({ state: 'kept', about, words: 'said', text, ...(reply.line?.private === true ? { private: true } : {}), change: reply.change });
    const others = near.filter(({ id }) => id !== reply.line?.id);
    return [
      `Kept: "${text}". The owner sees it under your answer with Undo.`,
      ...(others.length === 0 ? [] : [`These are about the same. When one of them no longer holds, call ${REMEMBER_TOOL} again with the same text and its id in \`replaces\`:\n${others.slice(0, 3).map(shown).join('\n')}`]),
    ].join('\n');
  }

  /** Both stand, and he decides on the card whether the new line takes the place of `old`. */
  private async keepBeside(text: string, about: MemoryAbout, old: MemoryLine): Promise<string> {
    const reply = await this.deps.memory.keep({ text, about, words: 'said', private: this.deps.private(), beside: old.id }, this.deps.reader);
    if (!reply.ok) {
      return `Error: it was not kept: ${reply.error}. Tell the owner.`;
    }
    if (reply.line?.id === old.id) {
      return 'You remember this already. Follow it; there is nothing new to keep.';
    }
    await this.gives([reply.line, old]);
    const at = this.lines.findIndex((one) => one.text === text && one.change !== undefined);
    const before = this.lines[at]?.change;
    if (before?.kept !== undefined && reply.change.kept !== undefined) {
      // It was kept open first; beside a private line it stands with the private ones only.
      await this.deps.memory.undo(before, this.deps.reader);
    }
    this.setRow(at, { state: 'open', about, text, words: 'said', ...asks(old), ...(reply.line?.private === true ? { private: true } : {}), change: { ...before, ...reply.change }, ...this.project() });
    return `Kept: "${text}". You still remember "${old.text}" too. The owner decides on a card under your answer whether the new line replaces it: Replace or Keep both.`;
  }

  private async forget(named: string, signal: AbortSignal | undefined): Promise<string> {
    const { replaced, near } = named === '' ? { replaced: null, near: [] } : await this.deps.memory.older(named, named, this.deps.reader);
    if (replaced === null) {
      await this.gives(near);
      return near.length === 0 ? `Error: nothing you remember fits "${named}". Look with ${MEMORY_SEARCH_TOOL}.` : `Error: more than one line fits. Call again with the id of the one he means:\n${near.map(shown).join('\n')}`;
    }
    await this.gives([replaced]);
    signal?.throwIfAborted();
    this.put({ state: 'open', about: replaced.about, words: 'confirmed', ...asks(replaced), ...this.project() });
    return 'This waits on a card under your answer until the owner presses Forget. It is still in your memory.';
  }

  /** The row at `at` as it stands now; none there: a new one. */
  private setRow(at: number, row: Omit<ChatMemoryEntry, 'id' | 'kind'>): void {
    if (at < 0) {
      this.put(row);
    } else {
      this.lines[at] = { kind: 'memory', id: this.lines[at]!.id, ...row };
    }
  }

  private put(row: Omit<ChatMemoryEntry, 'id' | 'kind'>): void {
    this.lines.push({ kind: 'memory', id: `${this.deps.turn}-${this.lines.length + 1}`, ...row });
  }

  private project(): { readonly project?: string } {
    const { project } = this.deps.reader;
    return typeof project === 'string' ? { project } : {};
  }

  /** The model hears these lines. A private one makes the chat private before that; one from a project's folder is noted with its place. */
  private async gives(lines: readonly (MemoryLine | undefined)[]): Promise<void> {
    const vault = lines.find((one) => one?.vaultId !== undefined)?.vaultId;
    if (vault !== undefined) {
      this.deps.workedIn(vault, [MEMORY_DIR]);
    }
    if (lines.some((one) => one?.private === true)) {
      await this.deps.notePrivate();
    }
  }
}
