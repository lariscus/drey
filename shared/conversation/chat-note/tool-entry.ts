import { normalizeEol } from './frontmatter.js';
import { parseToolLine } from './lines.js';
import { parseChatNote } from './parse.js';
import { TOOL_FENCE_TAG, type ChatToolEntry } from './types.js';
import { toolEntryLine } from './write.js';

/** The note with `next` in place of the tool line `is` finds; null where there is none. Pure string in, pure string out. */
export function withToolEntry(noteText: string, next: ChatToolEntry, is: (entry: ChatToolEntry | null) => boolean): string | null {
  const normalized = normalizeEol(noteText);
  const turn = parseChatNote(normalized).turns.find(({ tool }) => tool.some(is));
  if (turn === undefined) {
    return null;
  }
  const lines = normalized.slice(turn.start).split('\n');
  const fence = lines.indexOf(`\`\`\`${TOOL_FENCE_TAG}`);
  const at = lines.findIndex((line, index) => index > fence && is(parseToolLine(line)));
  if (fence < 0 || at < 0) {
    return null;
  }
  lines[at] = toolEntryLine(next);
  return normalized.slice(0, turn.start) + lines.join('\n');
}
