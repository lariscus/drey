/**
 * What one answer does with Pia's memory (ADR-0208). The model says what it wants to keep; the program decides how: a
 * sentence the owner himself wrote in this chat is kept at once, word for word. In other words, or after a text from
 * others, it waits on a card, for such a text can tell the model what to keep. Which older line it corrects is found by
 * the program too.
 */
import type { MemoryAbout, MemoryLine, MemoryReader, MemoryReply, PluginMemory } from '../../../shared/plugin-api';
import { MEMORY_BODY_MAX, MEMORY_DIR } from '../../../packages/workspace/src/memory/memory-entry';
import { namedByOwner } from '../../../packages/workspace/src/memory/memory-match';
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

  /** One call; the answer the model reads. */
  run(name: string, argsJson: string): Promise<string> {
    const args = argsOf(argsJson);
    switch (name) {
      case MEMORY_SEARCH_TOOL:
        return this.search(line(args['query']));
      case REMEMBER_TOOL:
        return this.remember(line(args['text']), args['about'] === 'project' ? 'project' : 'owner', line(args['replaces']));
      case FORGET_TOOL:
        return this.forget(line(args['line']));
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

  private async remember(text: string, about: MemoryAbout, named: string): Promise<string> {
    if (text === '') {
      return 'Error: `text` is missing: pass his sentence.';
    }
    const max = about === 'owner' ? OWNER_LINE_MAX : MEMORY_BODY_MAX;
    const said = saidByOwner(this.deps.messages(), text, max);
    const words = said.ok ? said.statement : text;
    if (words.length > max) {
      return `Error: a line has at most ${max} characters. Call again with the one sentence that matters.`;
    }
    const { replaced, clear, near } = await this.deps.memory.older(words, named, this.deps.reader);
    if (said.ok && this.deps.foreign().length === 0) {
      return replaced === null || clear ? this.keep(words, replaced?.about ?? about, replaced ?? undefined, near) : this.keepBeside(words, about, replaced);
    }
    const old = replaced !== null && (clear || named !== '') ? replaced : undefined;
    if (old !== undefined) {
      await this.gives([old]);
    }
    if ((old?.about ?? about) === 'project' && this.deps.reader.project === null) {
      return 'Error: no project is open, so there is no project memory. Keep it about the owner when it is about him.';
    }
    this.put({ state: 'open', about: old?.about ?? about, text: words, words: said.ok ? 'said' : 'confirmed', ...(old === undefined ? {} : { old: { id: old.id, text: old.text } }), ...this.project() });
    return `This waits on a card under your answer until the owner presses Keep: ${said.ok ? 'a text from others was read in this chat' : 'it is not a sentence he wrote himself'}. It is not in your memory yet.`;
  }

  private async keep(text: string, about: MemoryAbout, old: MemoryLine | undefined, near: readonly MemoryLine[]): Promise<string> {
    const reply = await this.deps.memory.keep({ text, about, words: 'said', private: this.deps.private(), ...(old === undefined ? {} : { replaces: old.id }) }, this.deps.reader);
    if (!reply.ok) {
      return `Error: it was not kept: ${reply.error}. Tell the owner.`;
    }
    if (reply.already) {
      return 'You remember this already. Follow it; there is nothing new to keep.';
    }
    await this.gives([reply.line, reply.old, ...near]);
    this.show(reply, { about, text });
    const others = near.filter(({ id }) => id !== reply.line?.id);
    return [
      `Kept: "${text}"${reply.old === undefined ? '.' : ` in place of "${reply.old.text}".`} The owner sees it under your answer with Undo.`,
      ...(others.length === 0 ? [] : [`These are about the same. When one of them no longer holds, call ${REMEMBER_TOOL} again with the same text and its id in \`replaces\`:\n${others.slice(0, 3).map(shown).join('\n')}`]),
    ].join('\n');
  }

  /** Nobody can say that the sentence takes the place of `old`: both stand, and he decides on the card. */
  private async keepBeside(text: string, about: MemoryAbout, old: MemoryLine): Promise<string> {
    const reply = await this.deps.memory.keep({ text, about, words: 'said', private: this.deps.private() }, this.deps.reader);
    if (!reply.ok) {
      return `Error: it was not kept: ${reply.error}. Tell the owner.`;
    }
    if (reply.line?.id === old.id) {
      return 'You remember this already. Follow it; there is nothing new to keep.';
    }
    await this.gives([reply.line, old]);
    const at = this.lines.findIndex((one) => one.text === text && one.change !== undefined);
    const hidden = reply.line?.private === true || old.private;
    this.setRow(at, { state: 'open', about, text, words: 'said', old: { id: old.id, text: old.text }, ...(hidden ? { private: true } : {}), change: { ...reply.change, ...(this.lines[at]?.change ?? {}) }, ...this.project() });
    return `Kept: "${text}". You still remember "${old.text}" too. The owner decides on a card under your answer whether the new line replaces it: Replace or Keep both.`;
  }

  private async forget(named: string): Promise<string> {
    const { replaced, near } = named === '' ? { replaced: null, near: [] } : await this.deps.memory.older(named, named, this.deps.reader);
    if (replaced === null) {
      await this.gives(near);
      return near.length === 0 ? `Error: nothing you remember fits "${named}". Look with ${MEMORY_SEARCH_TOOL}.` : `Error: more than one line fits. Call again with the id of the one he means:\n${near.map(shown).join('\n')}`;
    }
    await this.gives([replaced]);
    const asked = this.deps.foreign().length === 0 && namedByOwner(this.deps.messages().at(-1) ?? '', await this.deps.memory.search('', this.deps.reader), replaced.id);
    if (!asked) {
      this.put({ state: 'open', about: replaced.about, words: 'confirmed', old: { id: replaced.id, text: replaced.text }, ...this.project() });
      return 'This waits on a card under your answer until the owner presses Forget. It is still in your memory.';
    }
    const reply = await this.deps.memory.forget(replaced.id, this.deps.reader);
    if (!reply.ok) {
      return `Error: it was not taken out: ${reply.error}. Tell the owner.`;
    }
    this.show(reply, { about: replaced.about });
    return `Forgotten: "${replaced.text}". The owner sees it under your answer with Undo.`;
  }

  /** The row for something that is done. Kept first and set in an older line's place by a second call, it stays one row. */
  private show(reply: Extract<MemoryReply, { ok: true }>, { about, text }: { readonly about: MemoryAbout; readonly text?: string }): void {
    const before = text === undefined ? -1 : this.lines.findIndex((one) => one.state === 'kept' && one.text === text && one.old === undefined);
    const change = { ...(this.lines[before]?.change ?? {}), ...reply.change };
    const old = reply.old === undefined || change.left === undefined ? {} : { old: { id: change.left, text: reply.old.text } };
    const hidden = reply.line?.private === true || reply.old?.private === true;
    this.setRow(before, { state: 'kept', about, words: 'said', ...(text === undefined ? {} : { text }), ...old, ...(hidden ? { private: true } : {}), change });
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
