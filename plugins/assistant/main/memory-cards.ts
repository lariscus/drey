/**
 * The owner's click on a line of the memory under an answer (ADR-0208): Undo, and Keep or Discard on a card that waits.
 * What a click does is read from the chat's note, never from the window.
 */
import type { ChatNoteStore } from '../../../shared/conversation';
import type { FilingReads, MemoryReader, MemoryReply, PluginMemory } from '../../../shared/plugin-api';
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

  undo(ref: MemoryRowRef): Promise<MemoryPressed> {
    return this.once(ref, 'kept', async (entry) => {
      const reply = await this.deps.memory.undo(entry.change ?? {}, { mayReadPrivate: true });
      return settled(reply, { ...entry, state: 'undone' });
    });
  }

  keep(ref: MemoryRowRef): Promise<MemoryPressed> {
    return this.once(ref, 'open', async (entry, view) => {
      const reads = await this.deps.readsOf(ref.chat, view);
      // His own click, so what is private is within reach; whether the line is private goes by what the chat read.
      const reader = { mayReadPrivate: true, project: entry.project ?? null };
      const { text, about, words, old, change } = entry;
      if (!(await this.stands(old, reader)) || !(await this.stands(change?.kept === undefined || text === undefined ? undefined : { id: change.kept, text }, reader))) {
        return { kind: 'gone' };
      }
      // Kept already: only the old line goes.
      const goes = text === undefined || change !== undefined;
      const reply = goes ? await this.deps.memory.forget(old?.id ?? '', reader) : await this.deps.memory.keep({ text, about, words, private: reads.private, ...(old === undefined ? {} : { replaces: old.id }) }, reader);
      if (!reply.ok) {
        return settled(reply, entry);
      }
      const hidden = reply.line?.private === true || reply.old?.private === true;
      const left = reply.old === undefined || reply.change.left === undefined ? {} : { old: { id: reply.change.left, text: reply.old.text } };
      const { old: _old, project: _project, ...rest } = entry;
      return settled(reply, { ...rest, state: 'kept', pressed: true, change: { ...change, ...reply.change }, ...left, ...(hidden ? { private: true } : {}) });
    });
  }

  /** On a card that asks whether a kept line replaces another: both stay. */
  discard(ref: MemoryRowRef): Promise<MemoryPressed> {
    return this.once(ref, 'open', async (entry) => {
      const { old: _old, project: _project, ...both } = entry;
      return entry.change === undefined ? { ...entry, state: 'declined' } : { ...both, state: 'kept', pressed: true };
    });
  }

  /** The line still says what the card shows. */
  private async stands(line: { readonly id: string; readonly text: string } | undefined, reader: MemoryReader): Promise<boolean> {
    return line === undefined || (await this.deps.memory.search(line.id, reader)).some(({ id, text }) => id === line.id && text === line.text);
  }

  /** One click at a time. `work` answers the line as it stands now, or why nothing was changed. */
  private async once(ref: MemoryRowRef, from: ChatMemoryEntry['state'], work: (entry: ChatMemoryEntry, view: ChatNoteView) => Promise<ChatMemoryEntry | MemoryPressed>): Promise<MemoryPressed> {
    const key = JSON.stringify([ref.chat, ref.id]);
    if (this.running.has(key)) {
      return { kind: 'gone' };
    }
    this.running.add(key);
    try {
      const view = await this.deps.store.read(ref.chat);
      const entry = findMemory(view.turns, ref.id);
      if (entry?.state !== from) {
        return { kind: 'gone' };
      }
      const next = await work(entry, view);
      if (next.kind !== 'memory') {
        return next;
      }
      if (!(await this.deps.store.setMemory(ref.chat, next, from))) {
        this.deps.log(`chat ${ref.chat}: its note does not say what became of the line "${ref.id}" of the memory`);
      }
      return { kind: 'settled' };
    } finally {
      this.running.delete(key);
    }
  }
}

const settled = (reply: MemoryReply, next: ChatMemoryEntry): ChatMemoryEntry | MemoryPressed => (reply.ok ? next : reply.why === 'gone' ? { kind: 'gone' } : { kind: 'failed', error: reply.error });

/** The window's calls, each with the shape it must have; anything else rejects. */
export function handleMemory(handle: (channel: string, run: (payload: unknown) => unknown) => void, cards: MemoryCards): void {
  handle(MEMORY_IPC.undo, (payload) => cards.undo(rowOf(payload)));
  handle(MEMORY_IPC.keep, (payload) => cards.keep(rowOf(payload)));
  handle(MEMORY_IPC.discard, (payload) => cards.discard(rowOf(payload)));
}

function rowOf(payload: unknown): MemoryRowRef {
  const { chat, id } = (payload ?? {}) as Partial<Record<keyof MemoryRowRef, unknown>>;
  if (typeof chat !== 'string' || typeof id !== 'string') {
    throw new Error('a line is named by its chat and its id'); // i18n-ignore: a fault of the caller
  }
  return { chat, id };
}
