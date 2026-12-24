/**
 * D-313's second review: what a chat note will hold of a turn once it is appended — the texts as `parseChatNote`
 * reads them back (a trailing paragraph of link-only lines of a user turn becomes its attachments, not text). A cut
 * that names what was appended compares these, never the raw words that went in.
 */
import { parseChatNote } from './parse';
import type { ChatNoteTurn } from './types';
import { serializeTurn } from './write';

/** The texts of the turns the note holds after `turn` is appended to it, in order (one, unless its text holds a heading). */
export function storedTexts(turn: ChatNoteTurn): string[] {
  return parseChatNote(`\n${serializeTurn(turn)}\n`).turns.map((stored) => stored.text);
}
