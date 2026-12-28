/**
 * The card of a call that waits for the owner's click, as the ```drey-tool line `{"card":…}` of an answer (ADR-0204).
 * The line holds all the click needs, so it outlives a restart, and it goes from one state to the next only where it
 * still stands in the first: so a click counts once. Pure string in, pure string out.
 */
import { normalizeEol } from './frontmatter.js';
import { parseToolLine } from './lines.js';
import { parseChatNote } from './parse.js';
import { TOOL_FENCE_TAG, type ChatCardEntry, type ChatNoteTurn, type ChatToolEntry } from './types.js';
import { toolEntryLine } from './write.js';

const isCard = (entry: ChatToolEntry | null, id: string): entry is ChatCardEntry => entry?.kind === 'card' && entry.ask.id === id;

export function findCard(turns: readonly ChatNoteTurn[], id: string): ChatCardEntry | null {
  return turns.flatMap(({ tool }) => tool).find((entry): entry is ChatCardEntry => isCard(entry, id)) ?? null;
}

/** The note with `card` in place of the one with its id; null where that one is gone or in another state than `from`. */
export function setCard(noteText: string, card: ChatCardEntry, from: ChatCardEntry['state']): string | null {
  const normalized = normalizeEol(noteText);
  const { turns } = parseChatNote(normalized);
  const turn = turns.find(({ tool }) => tool.some((entry) => isCard(entry, card.ask.id) && entry.state === from));
  if (turn === undefined) {
    return null;
  }
  const lines = normalized.slice(turn.start).split('\n');
  const fence = lines.indexOf(`\`\`\`${TOOL_FENCE_TAG}`);
  const at = lines.findIndex((line, index) => index > fence && isCard(parseToolLine(line), card.ask.id));
  if (fence < 0 || at < 0) {
    return null;
  }
  lines[at] = toolEntryLine(card);
  return normalized.slice(0, turn.start) + lines.join('\n');
}
