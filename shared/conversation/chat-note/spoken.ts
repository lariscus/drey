/**
 * What was said in a chat note, by its lines (ADR-0226): the owner's messages and the answers. What the tools read, what
 * the model thought and the program's own records are blank lines, so a line keeps its number.
 */
import { frontmatterEnd } from '../../frontmatter-end';
import { normalizeEol, readChatNoteFrontmatter } from './frontmatter';
import { isAttachmentLine } from './lines';
import { turnHeading } from './speaker';
import { CONTEXT_FENCE_TAG, THINKING_FENCE_TAG, TOOL_FENCE_TAG } from './types';

export interface SpokenTurn {
  readonly role: 'user' | 'assistant';
  readonly at: string | null;
  /** Its heading and its last line, counted from 1. */
  readonly from: number;
  readonly to: number;
}

export interface SpokenChat {
  readonly title: string | null;
  readonly lines: readonly string[];
  readonly turns: readonly SpokenTurn[];
}

const RECORD_FENCE = new RegExp('^(`{3,})(?:' + [TOOL_FENCE_TAG, CONTEXT_FENCE_TAG, THINKING_FENCE_TAG].join('|') + ')$');
const RECORD_LINE = /^<!--\s*drey:/;

export function spokenChat(noteText: string): SpokenChat {
  const text = normalizeEol(noteText);
  const all = text.split('\n');
  const body = text.slice(0, frontmatterEnd(text)).split('\n').length - 1;
  const lines = all.map(() => '');
  const turns: SpokenTurn[] = [];
  let fence = 0;
  for (let at = body; at < all.length; at++) {
    const line = all[at]!;
    const turn = turnHeading(line, all[at + 1]);
    if (turn !== null) {
      fence = 0;
      closeTurn(turns, lines, at);
      turns.push({ ...turn, from: at + 1, to: all.length });
      lines[at] = line;
      continue;
    }
    const trimmed = line.trim();
    if (fence > 0) {
      fence = /^`{3,}$/.test(trimmed) && trimmed.length >= fence ? 0 : fence;
      continue;
    }
    fence = RECORD_FENCE.exec(trimmed)?.[1]!.length ?? 0;
    if (fence === 0 && turns.length > 0 && !RECORD_LINE.test(trimmed)) {
      lines[at] = line;
    }
  }
  closeTurn(turns, lines, all.length);
  return { title: readChatNoteFrontmatter(text).title, lines, turns };
}

/** Ends the last turn before line `end` (counted from 0) and blanks the links of the files that went with a message. */
function closeTurn(turns: SpokenTurn[], lines: string[], end: number): void {
  const last = turns.at(-1);
  if (last === undefined) {
    return;
  }
  turns[turns.length - 1] = { ...last, to: end };
  for (let at = end - 1; last.role === 'user' && at >= last.from && (lines[at]!.trim() === '' || isAttachmentLine(lines[at]!) !== null); at--) {
    lines[at] = '';
  }
}
