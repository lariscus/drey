/**
 * Words of a turn that read as the note's own structure: the heading of a turn, a ```drey-tool, ```drey-context or
 * ```drey-thinking fence, or the `drey:` comment under a heading. A space more keeps the parser from taking them for it;
 * on screen they look the same.
 */
import { normalizeEol } from './frontmatter.js';
import { isAttachmentLine } from './lines.js';
import { turnHeading } from './speaker.js';

const FENCE = /^([^\S\n]*`{3,})(?=drey-(?:tool|context|thinking)[^\S\n]*$)/gm;
const META = /^([^\S\n]*<!--[^\S\n]*drey)(?=:)/gm;

export const withoutOwnMarks = (text: string): string => withoutTurnHeadings(text).replace(FENCE, '$1 ').replace(META, '$1 ');

/** For words inside a fence, where a heading alone still opens a turn. */
export const withoutTurnHeadings = (text: string): string =>
  normalizeEol(text)
    .split('\n')
    .map((line, at, lines) => (turnHeading(line, lines[at + 1]) === null ? line : `##  ${line.slice(3)}`))
    .join('\n');

/** Whether the last paragraph is nothing but links: under an owner's turn it would read as the files he attached. */
export function endsInLinks(text: string): boolean {
  const last = normalizeEol(text).trimEnd().split(/\n[^\S\n]*\n/).at(-1) ?? '';
  return last.trim() !== '' && last.trim().split('\n').every((line) => isAttachmentLine(line) !== null);
}

/** The backticks around `text`: more than any line of it has, so that none closes the fence early. */
export function fenceAround(text: string): string {
  const longest = Math.max(0, ...[...text.matchAll(/^[^\S\n]*(`{3,})[^\S\n]*$/gm)].map(([, ticks]) => ticks!.length));
  return '`'.repeat(Math.max(4, longest + 1));
}
