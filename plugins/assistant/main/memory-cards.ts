/**
 * The owner's click on a line of the memory under an answer (ADR-0208): Undo, and the buttons of a card that waits.
 * What a click does is read from the chat's note, never from the window.
 */
import type { ChatNoteStore } from '../../../shared/conversation';
import type { FilingReads, MemoryKeep, MemoryReader, MemoryReply, PluginMemory } from '../../../shared/plugin-api';
import { findMemory, type ChatMemoryEntry, type ChatNoteView } from '../shared/chat-note.js';
import { MEMORY_IPC, type MemoryPressed, type MemoryRowRef } from '../shared/memory-card.js';

export interface MemoryCardsDeps {
  readonly store: Pick<ChatNoteStore, 'read' | 'setMemory'>;
  readonly memory: Pick<PluginMemory, 'search' | 'keep' | 'forget' | 'undo'>;
  readonly readsOf: (chat: string, view: ChatNoteView) => Promise<FilingReads>;
  readonly log: (message: string) => void;
}

export class MemoryCards {
  private readonly running = new Set<string>();

  constructor(private readonly deps: MemoryCardsDeps) {}

  /** Also while the card asks about a line that is kept already. */
  undo(ref: MemoryRowRef): Promise<MemoryPressed> {
    return this.once(ref, isDone, async (entry) => settled(await this.deps.memory.undo(entry.change ?? {}, { mayReadPrivate: true }), { ...entry, state: 'undone' }));
  }

  /** Keep, Replace or Forget: what the card shows happens. */
  keep(ref: MemoryRowRef): Promise<MemoryPressed> {
    return this.once(ref, isOpen, async (entry, view) => {
      const { text, old, change } = entry;
      const reader = readerOf(entry);
      if (!(await this.stands(old, reader)) || !(await this.stands(change?.kept === undefined || text === undefined ? undefined : { id: change.kept, text }, reader))) {
        return { kind: 'gone' };
      }
      // Kept already: only the old line goes.
      const goes = text === undefined || change !== undefined;
      const reply = goes ? await this.deps.memory.forget(old?.id ?? '', reader) : await this.stored(ref.chat, entry, view, old === undefined ? {} : { replaces: old.id });
      return settled(reply, pressed(entry, reply));
    });
  }

  /** The new line is kept, and the old one stays. */
  both(ref: MemoryRowRef): Promise<MemoryPressed> {
    return this.once(ref, isOpen, async (entry, view) => {
      if (entry.text === undefined || entry.old === undefined) {
        return { kind: 'gone' };
      }
      const reply = entry.change === undefined ? await this.stored(ref.chat, entry, view, { beside: entry.old.id }) : null;
      return reply === null ? pressed(entry) : settled(reply, pressed(entry, reply));
    });
  }

  /** Of a card about something that is not done. */
  discard(ref: MemoryRowRef): Promise<MemoryPressed> {
    return this.once(ref, (entry) => isOpen(entry) && entry.change === undefined, async (entry) => ({ ...entry, state: 'declined' }));
  }

  /** Whether the line is private goes by what the chat read, and by the old line. */
  private async stored(chat: string, entry: ChatMemoryEntry, view: ChatNoteView, old: Pick<MemoryKeep, 'replaces' | 'beside'>): Promise<MemoryReply> {
    const { text = '', about, words } = entry;
    const reads = await this.deps.readsOf(chat, view);
    return this.deps.memory.keep({ text, about, words, private: reads.private, ...old }, readerOf(entry));
  }

  /** The line still says what the card shows. */
  private async stands(line: { readonly id: string; readonly text: string } | undefined, reader: MemoryReader): Promise<boolean> {
    return line === undefined || (await this.deps.memory.search(line.id, reader)).some(({ id, text }) => id === line.id && text === line.text);
  }

  /** One click at a time. `work` answers the line as it stands now, or why nothing was changed. */
  private async once(ref: MemoryRowRef, from: (entry: ChatMemoryEntry) => boolean, work: (entry: ChatMemoryEntry, view: ChatNoteView) => Promise<ChatMemoryEntry | MemoryPressed>): Promise<MemoryPressed> {
    const key = JSON.stringify([ref.chat, ref.id]);
    if (this.running.has(key)) {
      return { kind: 'gone' };
    }
    this.running.add(key);
    try {
      const view = await this.deps.store.read(ref.chat);
      const entry = findMemory(view.turns, ref.id);
      if (entry === null || !from(entry)) {
        return { kind: 'gone' };
      }
      const next = await work(entry, view);
      if (next.kind !== 'memory') {
        return next;
      }
      if (!(await this.deps.store.setMemory(ref.chat, next, entry.state))) {
        this.deps.log(`chat ${ref.chat}: its note does not say what became of the line "${ref.id}" of the memory`);
      }
      return { kind: 'settled' };
    } finally {
      this.running.delete(key);
    }
  }
}

const isOpen = ({ state }: ChatMemoryEntry): boolean => state === 'open';
const isDone = ({ state, change }: ChatMemoryEntry): boolean => state === 'kept' || (state === 'open' && change !== undefined);

/** His own click, so what is private is within reach. */
const readerOf = ({ project }: ChatMemoryEntry): MemoryReader => ({ mayReadPrivate: true, project: project ?? null });

/** The row after his click, by what became of it. */
function pressed({ old: _old, project: _project, ...entry }: ChatMemoryEntry, reply?: MemoryReply): ChatMemoryEntry {
  const done = { ...entry, state: 'kept', pressed: true } as const;
  if (reply?.ok !== true) {
    return done;
  }
  const { line, old, change } = reply;
  const hidden = line?.private === true || old?.private === true;
  return { ...done, change: { ...entry.change, ...change }, ...(old === undefined || change.left === undefined ? {} : { old: { id: change.left, text: old.text } }), ...(hidden ? { private: true } : {}) };
}

const settled = (reply: MemoryReply, next: ChatMemoryEntry): ChatMemoryEntry | MemoryPressed => (reply.ok ? next : reply.why === 'gone' ? { kind: 'gone' } : { kind: 'failed', error: reply.error });

/** The window's calls, each with the shape it must have; anything else rejects. */
export function handleMemory(handle: (channel: string, run: (payload: unknown) => unknown) => void, cards: MemoryCards): void {
  handle(MEMORY_IPC.undo, (payload) => cards.undo(rowOf(payload)));
  handle(MEMORY_IPC.keep, (payload) => cards.keep(rowOf(payload)));
  handle(MEMORY_IPC.both, (payload) => cards.both(rowOf(payload)));
  handle(MEMORY_IPC.discard, (payload) => cards.discard(rowOf(payload)));
}

function rowOf(payload: unknown): MemoryRowRef {
  const { chat, id } = (payload ?? {}) as Partial<Record<keyof MemoryRowRef, unknown>>;
  if (typeof chat !== 'string' || typeof id !== 'string') {
    throw new Error('a line is named by its chat and its id'); // i18n-ignore: a fault of the caller
  }
  return { chat, id };
}
