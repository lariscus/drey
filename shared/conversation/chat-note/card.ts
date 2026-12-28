/**
 * The card of a call that waits for the owner's click, as the ```drey-tool line `{"card":…}` of an answer (ADR-0204).
 * The line holds all the click needs, so it outlives a restart, and it goes from one state to the next only where it
 * still stands in the first: so a click counts once. Pure string in, pure string out.
 */
import { withToolEntry } from './tool-entry.js';
import type { ChatCardEntry, ChatNoteTurn, ChatToolEntry } from './types.js';

const isCard = (entry: ChatToolEntry | null, id: string): entry is ChatCardEntry => entry?.kind === 'card' && entry.ask.id === id;

export function findCard(turns: readonly ChatNoteTurn[], id: string): ChatCardEntry | null {
  return turns.flatMap(({ tool }) => tool).find((entry): entry is ChatCardEntry => isCard(entry, id)) ?? null;
}

/** The note with `card` in place of the one with its id; null where that one is gone or in another state than `from`. */
export function setCard(noteText: string, card: ChatCardEntry, from: ChatCardEntry['state']): string | null {
  return withToolEntry(noteText, card, (entry) => isCard(entry, card.ask.id) && entry.state === from);
}
