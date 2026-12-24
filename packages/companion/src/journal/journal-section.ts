/**
 * Pia's section of the daily note (req-550): a heading `## Pia` and one list line per fact,
 * the plain sentence followed by its source link. She writes only under her own heading: the rest of the note
 * stays byte for byte as it was, its line ends included. Without the heading the section is added at the end.
 * Pure; the host reads the note, calls this and writes the result through the guarded save.
 */
import type { JournalFact } from '../core/memory-store';

/** The heading her entries live under. */
export const JOURNAL_HEADING = '## Pia';

const HEADING = /^## Pia[ \t]*$/;
/** The next heading of level one or two ends her section; a deeper heading belongs to it. */
const SECTION_END = /^#{1,2}[ \t]/;

/** One fact as its list line: `- <sentence> ([label](target))`. Em dashes become commas (§6.2 *Form*). */
export function journalLine(fact: Pick<JournalFact, 'sentence' | 'source'>): string {
  const sentence = fact.sentence.replace(/\s*—\s*/g, ', ').replace(/\s+/g, ' ').trim();
  const label = fact.source.label.replace(/[[\]\r\n]/g, '');
  const target = fact.source.target.replace(/[\s()]/g, encodeURIComponent);
  return target === '' ? `- ${sentence} (${label})` : `- ${sentence} ([${label}](${target}))`;
}

/**
 * The note's text with the facts appended to her section; the text unchanged when there are none. A fact whose
 * line her section already holds is skipped (req-556): a flush whose note write landed but whose `markWritten`
 * failed leaves the facts pending, and the next flush must not write them a second time.
 */
export function withJournal(text: string, facts: readonly Pick<JournalFact, 'sentence' | 'source'>[]): string {
  if (facts.length === 0) {
    return text;
  }
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => HEADING.test(line));
  const end = start < 0 ? -1 : sectionEnd(lines, start);
  const held = new Set(start < 0 ? [] : lines.slice(start + 1, end).map((line) => line.trimEnd()));
  const added = [...new Set(facts.map(journalLine))].filter((line) => !held.has(line));
  if (added.length === 0) {
    return text;
  }
  if (start < 0) {
    return appendSection(lines, added, eol);
  }
  let last = end - 1;
  while (last > start && lines[last]!.trim() === '') {
    last--;
  }
  const head = lines.slice(0, last + 1);
  const gap = last === start ? [''] : [];
  return [...head, ...gap, ...added, ...lines.slice(last + 1)].join(eol);
}

/**
 * req-542: her section's entries as the note holds them now (the owner may have edited or deleted them: she
 * reads what is there, not what she wrote, §6.2): the `- ` lines under `## Pia`, empty when there are none.
 */
export function journalEntriesOf(text: string | null): readonly string[] {
  if (text === null) return [];
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => HEADING.test(line));
  if (start < 0) return [];
  return lines
    .slice(start + 1, sectionEnd(lines, start))
    .map((line) => line.trimEnd())
    .filter((line) => /^[-*] \S/.test(line));
}

/** The line after her section: the next heading of level one or two, or the note's end. */
function sectionEnd(lines: readonly string[], start: number): number {
  for (let i = start + 1; i < lines.length; i++) {
    if (SECTION_END.test(lines[i]!)) {
      return i;
    }
  }
  return lines.length;
}

function appendSection(lines: readonly string[], added: readonly string[], eol: string): string {
  const body = [...lines];
  const endsWithNewline = body.length > 0 && body[body.length - 1] === '';
  while (body.length > 0 && body[body.length - 1]!.trim() === '') {
    body.pop();
  }
  const before = body.length === 0 ? [] : [...body, ''];
  return [...before, JOURNAL_HEADING, '', ...added, ...(endsWithNewline || body.length === 0 ? [''] : [])].join(eol);
}
