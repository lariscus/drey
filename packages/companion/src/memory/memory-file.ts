/**
 * Pia's `memory.md` (specs/ticket-schema/personas.md): a confirmed card line is appended in the persona
 * memory's line form, `- <date> · <ticket or —> · pia/<model> · <lesson>`, under `# Memory`; the file keeps
 * at most 200 entries, oldest out. Nothing else of the file is rewritten (req-556): the new entries go after
 * the section's last line, prose between entries and the file's line ends stay where they were. A line the file
 * already holds (same ticket, author and lesson, whatever its date, pinned or not) is not written again, so a
 * confirm retried after a failed state write appends nothing twice.
 */
import type { CardLine } from '../core/memory-store';
import type { CompanionFiles } from '../ports/companion-files';
import { withoutEntries } from './memory-entries';

export const MEMORY_LINES_MAX = 200;

const HEADING = '# Memory';

/** The next heading of level one or two ends the `# Memory` section. */
const SECTION_END = /^#{1,2}[ \t]/;

/** An entry without its date: what makes two entries the same line. */
function bodyOf(line: CardLine): string {
  return `${line.ticket ?? '—'} · pia/${line.model.replace(/\s+/g, '-')} · ${line.text}`;
}

function entryOf(line: CardLine, date: string): string {
  return `- ${date} · ${bodyOf(line)}`;
}

/** The dateless body of an existing `- <date> · …` row, without the ` [pinned]` mark the owner may have added. */
function bodyOfRow(row: string): string {
  return row
    .replace(/^- [^·]*· /, '')
    .replace(/[ \t]+\[pinned\][ \t]*$/, '')
    .trimEnd();
}

export class MemoryFile {
  constructor(
    private readonly files: CompanionFiles,
    private readonly path: string,
  ) {}

  read(): Promise<string | null> {
    return this.files.read(this.path);
  }

  /** Removes the rows of these lesson keys (req-542, *drop* on an ageing line); nothing else of the file changes. */
  async remove(keys: ReadonlySet<string>): Promise<void> {
    const text = await this.files.read(this.path);
    if (text === null || keys.size === 0) return;
    const after = withoutEntries(text, keys);
    if (after !== text) await this.files.write(this.path, after);
  }

  async append(lines: readonly CardLine[], date: string): Promise<void> {
    if (lines.length === 0) return;
    const text = (await this.files.read(this.path)) ?? `${HEADING}\n`;
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const rows = text.split(/\r?\n/);
    const held = new Set(rows.filter((row) => row.startsWith('- ')).map(bodyOfRow));
    const added: string[] = [];
    for (const line of lines) {
      if (!held.has(bodyOf(line))) {
        held.add(bodyOf(line));
        added.push(entryOf(line, date));
      }
    }
    if (added.length === 0) return;
    await this.files.write(this.path, capped(withEntries(rows, added), MEMORY_LINES_MAX).join(eol));
  }
}

/** Where the section lies in the file's lines: its heading and the line after its last non-blank one. */
function sectionOf(rows: readonly string[]): { readonly heading: number; readonly end: number } | null {
  const heading = rows.findIndex((row) => row.trim() === HEADING);
  if (heading < 0) {
    return null;
  }
  let end = rows.length;
  for (let i = heading + 1; i < rows.length; i++) {
    if (SECTION_END.test(rows[i]!)) {
      end = i;
      break;
    }
  }
  while (end > heading + 1 && rows[end - 1]!.trim() === '') {
    end--;
  }
  return { heading, end };
}

/** The rows with the entries after the section's last line — the section added at the end when there is none. */
function withEntries(rows: readonly string[], added: readonly string[]): string[] {
  const section = sectionOf(rows);
  if (section === null) {
    const body = [...rows];
    while (body.length > 0 && body[body.length - 1]!.trim() === '') body.pop();
    return [...body, ...(body.length === 0 ? [] : ['']), HEADING, '', ...added, ''];
  }
  const gap = section.end === section.heading + 1 ? [''] : [];
  const tail = rows.slice(section.end);
  return [...rows.slice(0, section.end), ...gap, ...added, ...(tail.length === 0 ? [''] : tail)];
}

/** At most `max` entries in the file: the oldest leave, every other line stays. */
function capped(rows: readonly string[], max: number): string[] {
  let over = rows.filter((row) => row.startsWith('- ')).length - max;
  return rows.filter((row) => {
    if (over > 0 && row.startsWith('- ')) {
      over--;
      return false;
    }
    return true;
  });
}
