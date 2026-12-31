/**
 * `vault_read` (ADR-0071): one file as numbered lines — whole when it is
 * short, otherwise a range, with a last line that says how to continue.
 * A file that is open in the editor is read as its tab shows it, unsaved
 * changes included. A PDF is read by its pages (`read-pdf.ts`), a workbook by its sheets (`read-office.ts`).
 */
import { spokenChat } from '../conversation';
import { isReadAsText } from '../external-document';
import { splitSections } from '../heading-sections';
import { isLinkedFileRefusal } from '../../packages/workspace/src/deny/linked-file';
import { currentText } from './current-text';
import { errandsSeen } from './errand';
import type { GivenTexts } from './given';
import { isPdfPath } from '../pdf-text';
import { isPicturePath } from '../pictures';
import { isOfficePath } from '../office-files';
import { officePort, readOffice } from './read-office';
import { pdfPort, readPdf } from './read-pdf';
import { ToolScope } from './scope';
import { fail, McpToolResult, ok, refuse, VaultToolDeps } from './types';
import { waitingBeside } from './waiting';

export const READ_DEFAULT_LINES = 400;
export const READ_MAX_LINES = 1000;
/** Where the model's window is not known a range stops early at this size — below the tool loop's own cap, so the continuation line survives. */
export const READ_MAX_CHARS = 12_000;
/** What the last lines of an answer may take besides the text. */
const FOOTER_ROOM = 2_000;

/** How much one read may return: up to the window's share where it is known, all lines asked for among them. */
function readRoom(resultChars: number | undefined): { readonly chars: number; readonly lines: number; readonly unasked: number } {
  return resultChars === undefined
    ? { chars: READ_MAX_CHARS, lines: READ_MAX_LINES, unasked: READ_DEFAULT_LINES }
    : { chars: Math.max(READ_MAX_CHARS, resultChars - FOOTER_ROOM), lines: Infinity, unasked: Infinity };
}

function positiveInt(raw: unknown): number | null {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : null;
}

const foldHeading = (text: string): string =>
  text.replace(/^#+\s*/, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** The 1-based line range of the section under `heading`, or the headings to choose from. */
export function sectionRange(
  content: string,
  heading: string,
): { from: number; to: number; others: number[] } | { headings: string[] } {
  const total = content.split('\n').length;
  const sections = splitSections(content).filter((section) => section.level > 0);
  const wanted = foldHeading(heading);
  // Exact matches first, otherwise the headings that contain the text. The first match is read;
  // every other match is named by its line, so a repeated heading is never silently the wrong one.
  let matches = sections.flatMap((section, at) => (foldHeading(section.heading) === wanted ? [at] : []));
  if (matches.length === 0) {
    matches = sections.flatMap((section, at) => (foldHeading(section.heading).includes(wanted) ? [at] : []));
  }
  const index = matches[0] ?? -1;
  if (index === -1 || wanted === '') {
    return { headings: sections.map((section) => section.heading) };
  }
  // The section runs to the next heading of the same or a higher level:
  // its sub-sections belong to it.
  const { level } = sections[index];
  const next = sections.slice(index + 1).find((section) => section.level <= level);
  return {
    from: sections[index].line,
    to: next !== undefined ? next.line - 1 : total,
    others: matches.slice(1).map((at) => sections[at].line),
  };
}

export async function vaultRead(
  deps: Pick<VaultToolDeps, 'vault' | 'openDocs' | 'pdf' | 'office'>,
  scope: ToolScope,
  args: Record<string, unknown>,
  { given, errandNames, signal, resultChars }: { readonly resultChars?: number; readonly given?: GivenTexts; readonly errandNames?: readonly string[]; readonly signal?: AbortSignal } = {},
): Promise<McpToolResult> {
  const room = readRoom(resultChars);
  const located = scope.locate(args['path'], args['vault']);
  if ('error' in located) {
    return fail(located.error);
  }
  const { vault: target, path } = located;
  const refused = await scope.readRefusal(target.id, path);
  if (refused !== null) {
    return refuse(refused);
  }
  const pdf = isPdfPath(path) ? pdfPort(deps) : null;
  if (pdf !== null) {
    return readPdf(pdf, scope, { vault: target, path, chars: room.chars }, args, signal);
  }
  const office = isOfficePath(path) ? officePort(deps) : null;
  if (office !== null) {
    return readOffice(office, scope, { vault: target, path, chars: room.chars }, args, { shownLines: (text) => shownLines(path, text, args, room), ...(signal === undefined ? {} : { signal }) });
  }
  if (scope.looks && isPicturePath(path)) {
    return fail(`Error: ${path} is a picture. Look at it with vault_look.`);
  }
  if (!isReadAsText(path)) {
    return fail(`Error: ${path} is not a text file and cannot be read as one.`);
  }
  const current = await currentText(deps, target.id, path).catch((error: unknown) => {
    if (isLinkedFileRefusal(error)) {
      return error;
    }
    throw error;
  });
  // Judged again: the way to the file may have become a link after the first look.
  const moved = await scope.readRefusal(target.id, path);
  if (moved !== null) {
    return refuse(moved);
  }
  if (isLinkedFileRefusal(current)) {
    return refuse(`Error: ${path} is not read: ${current.message}.`);
  }
  if (current === null) {
    return fail(
      `Error: there is no file "${path}" in ${target.name}. Check the path with vault_list — paths are vault-relative and include the folder.`,
    );
  }
  // Of a chat what was said, not what its tools read (ADR-0226).
  const content = scope.isChat(target.id, path) ? spokenChat(current.text).lines.join('\n') : current.text;
  const waiting = await waitingBeside(deps, scope, { vaultId: target.id, path, current });
  if (content === '') {
    return ok(`${path} is empty.${waiting}`);
  }
  const shown = shownLines(path, content, args, room);
  if ('error' in shown) {
    return fail(shown.error);
  }
  given?.asked(args, target.id, path);
  given?.part(target.id, path, content, shown.from, shown.last);
  return ok(`${shown.text}${waiting}${errandsSeen(content, errandNames, shown.from, shown.last)}`);
}

/** The numbered lines a call asks for, with the last line that says how to go on. */
function shownLines(path: string, content: string, args: Record<string, unknown>, room: ReturnType<typeof readRoom>): { readonly text: string; readonly from: number; readonly last: number } | { readonly error: string } {
  const lines = content.split('\n');
  // A file ends with a line break: the empty piece after it is not a line.
  const total = lines.length > 1 && lines[lines.length - 1] === '' ? lines.length - 1 : lines.length;
  let from = positiveInt(args['start_line']) ?? 1;
  let count = Math.min(room.lines, positiveInt(args['line_count']) ?? room.unasked);
  let section = '';
  if (typeof args['heading'] === 'string' && args['heading'].trim() !== '') {
    const range = sectionRange(content, args['heading']);
    if ('headings' in range) {
      return {
        error:
          range.headings.length === 0
            ? `Error: ${path} has no headings — read it by line range instead.`
            : `Error: no heading "${args['heading'].trim()}" in ${path}. Its headings: ${range.headings.map((heading) => `"${heading}"`).join(', ')}.`,
      };
    }
    from = range.from;
    count = Math.min(room.lines, range.to - range.from + 1);
    section = ` — section "${args['heading'].trim()}"`;
    if (range.others.length > 0) {
      section += ` (also at line${range.others.length > 1 ? 's' : ''} ${range.others.join(', ')} — read one with start_line)`;
    }
  }
  if (from > total) {
    return { error: `Error: ${path} has only ${total} lines — start_line ${from} is past its end.` };
  }

  const out: string[] = [];
  let chars = 0;
  let last = from - 1;
  const end = Math.min(total, from + count - 1);
  for (let line = from; line <= end; line++) {
    const row = `${line}: ${lines[line - 1]}`;
    if (chars + row.length > room.chars && out.length > 0) {
      break;
    }
    out.push(row);
    chars += row.length + 1;
    last = line;
  }
  const whole = from === 1 && last === total;
  const footer = whole
    ? `[${path}${section} — all ${total} lines]`
    : last < total
      ? `[${path}${section} — lines ${from}–${last} of ${total}. Continue with start_line=${last + 1}.]`
      : `[${path}${section} — lines ${from}–${last} of ${total}, the end of the file.]`;
  return { text: `${out.join('\n')}\n${footer}`, from, last };
}
