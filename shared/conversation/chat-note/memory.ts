/**
 * What Pia kept in an answer, as the ```drey-tool line `{"memory":…}` (ADR-0208). The line holds all that Undo and a
 * click on its card need, so both work after a restart, and it goes from one state to the next only where it still
 * stands in the first: so a click counts once.
 */
import { withToolEntry } from './tool-entry.js';
import type { ChatMemoryEntry, ChatNoteTurn, ChatToolEntry } from './types.js';

const isMemory = (entry: ChatToolEntry | null, id: string): entry is ChatMemoryEntry => entry?.kind === 'memory' && entry.id === id;

export function findMemory(turns: readonly ChatNoteTurn[], id: string): ChatMemoryEntry | null {
  return turns.flatMap(({ tool }) => tool).find((entry): entry is ChatMemoryEntry => isMemory(entry, id)) ?? null;
}

/** The note with `next` in place of the line with its id; null where that one is gone or in another state than `from`. */
export function setMemory(noteText: string, next: ChatMemoryEntry, from: ChatMemoryEntry['state']): string | null {
  return withToolEntry(noteText, next, (entry) => isMemory(entry, next.id) && entry.state === from);
}
