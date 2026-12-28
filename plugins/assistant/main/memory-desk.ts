/**
 * What one answer does with Pia's memory (ADR-0208). The model says what it wants to keep; the program decides how: a
 * sentence the owner himself wrote in this chat is kept at once, word for word. In other words, or after a text from
 * others, it waits on a card, for such a text can tell the model what to keep. Which older line it corrects is found by
 * the program too.
 */
import type { MemoryAbout, MemoryLine, MemoryReader, MemoryReply, PluginMemory } from '../../../shared/plugin-api';
import { MEMORY_BODY_MAX } from '../../../packages/workspace/src/memory/memory-entry';
import { saidByOwner } from '../../../packages/workspace/src/memory/own-words/own-words';
import { OWNER_LINE_MAX } from '../../../packages/workspace/src/memory/stores/owner-line';
import type { ChatMemoryEntry } from '../shared/chat-note.js';
import { FORGET_TOOL, MEMORY_SEARCH_TOOL, REMEMBER_TOOL } from './memory-tools.js';

export interface MemoryDeskDeps {
  readonly memory: PluginMemory;
  readonly reader: MemoryReader;
  /** The workspace the chat runs in; null: none. */
  readonly project: string | null;
  /** The owner's messages in this chat, oldest first, without what he quotes. */
  readonly messages: () => readonly string[];
  /** The chat read something private. */
  readonly private: () => boolean;
  /** Records that it does now; rejects where that cannot be written. */
  readonly notePrivate: () => Promise<void>;
  /** Where text from others in this chat came from. */
  readonly foreign: () => readonly string[];
  /** Makes the ids of this answer's lines its own in the chat. */
  readonly turn: string;
}

/** He asks for something to go. */
const LETS_GO = /(?:^|[^\p{L}])(?:vergiss|vergessen|vergesse|lösch\w*|streich\w*|entfern\w*|weg damit|nicht mehr|nimmer|forget|delete|remove|drop|no longer|any ?more)(?![\p{L}])/iu;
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
    await this.readPrivate(found);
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
    const { replaced, near } = await this.deps.memory.older(words, named, this.deps.reader);
    const old = replaced ?? undefined;
    if (said.ok && this.deps.foreign().length === 0) {
      return this.keep(words, old?.about ?? about, old, near);
    }
    if (old !== undefined) {
      await this.readPrivate([old]);
    }
    this.put({ state: 'open', about: old?.about ?? about, text: words, words: said.ok ? 'said' : 'confirmed', ...(old === undefined ? {} : { old: { id: old.id, text: old.text } }), ...this.place() });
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
    await this.readPrivate([reply.line, reply.old]);
    this.show(reply, { about, text });
    const others = near.filter(({ id }) => id !== reply.line?.id);
    return [
      `Kept: "${text}"${reply.old === undefined ? '.' : ` in place of "${reply.old.text}".`} The owner sees it under your answer with Undo.`,
      ...(others.length === 0 ? [] : [`These are about the same. When one of them no longer holds, call ${REMEMBER_TOOL} again with the same text and its id in \`replaces\`:\n${others.slice(0, 3).map(shown).join('\n')}`]),
    ].join('\n');
  }

  private async forget(named: string): Promise<string> {
    const { replaced, near } = named === '' ? { replaced: null, near: [] } : await this.deps.memory.older(named, named, this.deps.reader);
    if (replaced === null) {
      return near.length === 0 ? `Error: nothing you remember fits "${named}". Look with ${MEMORY_SEARCH_TOOL}.` : `Error: more than one line fits. Call again with the id of the one he means:\n${near.map(shown).join('\n')}`;
    }
    await this.readPrivate([replaced]);
    const asked = LETS_GO.test(this.deps.messages().at(-1) ?? '') && this.deps.foreign().length === 0;
    if (!asked) {
      this.put({ state: 'open', about: replaced.about, words: 'confirmed', old: { id: replaced.id, text: replaced.text }, ...this.place() });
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
    const row: Omit<ChatMemoryEntry, 'id' | 'kind'> = { state: 'kept', about, words: 'said', ...(text === undefined ? {} : { text }), ...old, ...(hidden ? { private: true } : {}), change };
    if (before < 0) {
      this.put(row);
    } else {
      this.lines[before] = { kind: 'memory', id: this.lines[before]!.id, ...row };
    }
  }

  private put(row: Omit<ChatMemoryEntry, 'id' | 'kind'>): void {
    this.lines.push({ kind: 'memory', id: `${this.deps.turn}-${this.lines.length + 1}`, ...row });
  }

  private place(): { readonly project?: string } {
    return this.deps.project === null ? {} : { project: this.deps.project };
  }

  /** Whoever got a private line has read something private: the chat says so before the model hears it. */
  private async readPrivate(lines: readonly (MemoryLine | undefined)[]): Promise<void> {
    if (lines.some((one) => one?.private === true)) {
      await this.deps.notePrivate();
    }
  }
}
