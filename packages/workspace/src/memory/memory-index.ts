import { MEMORY_INDEX_MAX_CHARS, MEMORY_INDEX_MAX_LINES, MEMORY_TITLE_MAX, memoryLine, type MemoryEntry } from './memory-entry';
import { memoryOrder } from './memory-rank';

/** The index as text and how many entries it shows of how many there are. */
export interface MemoryIndex {
  readonly text: string;
  readonly shown: number;
  readonly total: number;
}

export const MEMORY_INDEX_HEAD = '# Workspace memory';

/** One index line: the id (the file to read), the title within its cap, and where it came from. */
export function memoryIndexLine(entry: MemoryEntry): string {
  const from = entry.source.ticket ?? entry.source.kind;
  return `- ${entry.id}: ${memoryLine(entry.title, MEMORY_TITLE_MAX)} (${from}, ${entry.source.date})`;
}

/**
 * The capped index (ADR-0127 rules 1 and 4; req-702): a head line and one line per insight in the order by use
 * (`memory-rank.ts` — new ones first, then the most useful), until {@link MEMORY_INDEX_MAX_LINES} lines or
 * {@link MEMORY_INDEX_MAX_CHARS} characters are reached. What does not fit stays on disk and on the Memory page
 * until the dream archives it.
 */
export function memoryIndexOf(entries: readonly MemoryEntry[], today: string): MemoryIndex {
  const lines: string[] = [MEMORY_INDEX_HEAD, ''];
  let size = lines.join('\n').length;
  let shown = 0;
  for (const entry of memoryOrder(entries, today)) {
    const line = memoryIndexLine(entry);
    if (shown >= MEMORY_INDEX_MAX_LINES || size + line.length + 1 > MEMORY_INDEX_MAX_CHARS) {
      break;
    }
    lines.push(line);
    size += line.length + 1;
    shown += 1;
  }
  return { text: `${lines.join('\n')}\n`, shown, total: entries.length };
}
