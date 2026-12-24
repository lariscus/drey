/**
 * What changed in a document between two texts, written for a model (req-674, review O-1): the
 * changed sections labelled by their heading, each with the changed lines and one line of context
 * as a unified diff. The Assistant puts it before the document in the next turn of a note's chat,
 * so Pia sees what the owner typed since her last turn without finding it herself. Pure; the
 * sections come from {@link diffNoteSections}, the lines from {@link lineDiff}.
 *
 * Prompt text.
 */
import { lineDiff, type DiffRow } from '../text-diff';
import { diffNoteSections, type SectionChange } from './section-diff';

/** Above this the block lists the changed sections only; the document below carries the text. */
export const SECTION_CHANGES_MAX_CHARS = 8000;

/** Context lines kept around a changed line. */
const CONTEXT = 1;

export const SECTION_CHANGES_LEAD = "the owner's own edits, and any of your suggestions he accepted. The document under DOCUMENT holds them already.";

interface ChangedPart {
  readonly label: string;
  readonly change: SectionChange;
  readonly before: string | null;
  readonly after: string | null;
}

function rowsOf(before: string | null, after: string | null): DiffRow[] {
  if (before === null || after === null) {
    const type = before === null ? 'add' : 'del';
    return (before ?? after ?? '').split('\n').map((text) => ({ type, text, beforeLine: null, afterLine: null }));
  }
  return lineDiff(before, after);
}

/** The changed rows with {@link CONTEXT} lines around each, a `…` line between runs that are apart. */
function unified(rows: readonly DiffRow[]): string[] {
  const keep = rows.map((row, i) => rows.slice(Math.max(0, i - CONTEXT), i + CONTEXT + 1).some((near) => near.type !== 'context') || row.type !== 'context');
  const out: string[] = [];
  let gap = false;
  rows.forEach((row, i) => {
    if (!keep[i]) {
      gap = out.length > 0;
      return;
    }
    if (gap) {
      out.push(' …');
      gap = false;
    }
    out.push(`${row.type === 'add' ? '+' : row.type === 'del' ? '-' : ' '}${row.text}`);
  });
  return out;
}

function fenceFor(lines: readonly string[]): string {
  const longest = lines.reduce((most, line) => Math.max(most, ...[...line.matchAll(/`+/g)].map((m) => m[0].length)), 0);
  return '`'.repeat(Math.max(3, longest + 1));
}

function partBlock(part: ChangedPart): string {
  const lines = unified(rowsOf(part.before, part.after));
  const fence = fenceFor(lines);
  return [`${part.label} — ${part.change}`, `${fence}diff`, ...lines, fence].join('\n');
}

function changedParts(before: string, after: string): ChangedPart[] {
  const diff = diffNoteSections(after, before);
  const parts: ChangedPart[] = [];
  if (diff.preamble.change !== 'unchanged') {
    parts.push({ label: '(before the first heading)', change: diff.preamble.change, before: diff.preamble.before, after: diff.preamble.after });
  }
  for (const section of diff.sections) {
    if (section.change !== 'unchanged') {
      parts.push({ label: `${'#'.repeat(section.level)} ${section.title}`, change: section.change, before: section.before, after: section.after });
    }
  }
  return parts;
}

/**
 * The block for the user message, or `null` when nothing changed. `before` is the text Pia saw at
 * the end of her last turn, `after` the text now; line endings do not count as a change.
 */
export function sectionChangesBlock(path: string, before: string, after: string): string | null {
  const was = before.replace(/\r\n/g, '\n');
  const now = after.replace(/\r\n/g, '\n');
  if (was === now) {
    return null;
  }
  const parts = changedParts(was, now);
  const head = `CHANGES SINCE YOUR LAST TURN (${path}) — ${SECTION_CHANGES_LEAD}`;
  if (parts.length === 0) {
    return `${head}\nOnly blank lines or spacing changed.`;
  }
  const full = [head, ...parts.map(partBlock)].join('\n\n');
  if (full.length <= SECTION_CHANGES_MAX_CHARS) {
    return full;
  }
  return `${head}\nToo much changed to show line by line. Changed sections:\n${parts.map((part) => `- ${part.label} — ${part.change}`).join('\n')}`;
}
