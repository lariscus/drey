/** What a chat hands on and keeps where the model reads web pages the owner has open himself (ADR-0183). */
import type { ChatNoteTurn, ChatToolEntry } from '../../../shared/conversation';
import { readsOwnTabs } from '../../../shared/web-tab-tools';
import type { AskRequest } from '../shared/ask';

const NOT_KEPT = "What this call showed of the owner's tabs is not kept. Call the tool again if the question needs it.";

/**
 * The turn's tool lines for the chat's file: the text of his pages is not in it, nor what tabs were open. An error stays,
 * for Drey wrote it itself.
 */
export function withoutTabTexts(entries: readonly ChatToolEntry[]): ChatToolEntry[] {
  const theirs = new Set(entries.flatMap((entry) => (entry.kind === 'call' && readsOwnTabs(entry.name) ? [entry.id] : [])));
  // i18n-ignore: the tool loop's failure prefix, not text on screen
  return entries.map((entry) => (entry.kind === 'result' && theirs.has(entry.id) && !entry.content.startsWith('Error:') ? { ...entry, content: NOT_KEPT } : entry));
}

/** His own lines of a message: a quoted selection stands above them, and answers to the model's questions repeat its words. */
const ownLines = (text: string): string =>
  text
    .split('\n')
    .filter((line) => !line.startsWith('>'))
    .join('\n');

/** What the owner typed in this conversation so far. */
export function typedMessages(turns: readonly ChatNoteTurn[], request: Pick<AskRequest, 'question' | 'answers'>): readonly string[] {
  const before = turns.flatMap((turn) => (turn.role === 'user' && turn.meta.answers === undefined ? [turn.text] : []));
  return [...before, ...((request.answers ?? []).length === 0 ? [request.question] : [])].map(ownLines);
}
