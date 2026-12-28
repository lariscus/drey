/**
 * Words of a turn that read as a record of Drey's own: a ```drey-tool, ```drey-context or ```drey-thinking fence, or the
 * `drey:` comment under a heading. A space inside keeps the parser from taking them for one; on screen they look the same.
 */
const FENCE = /^([^\S\n]*`{3,})(?=drey-(?:tool|context|thinking)[^\S\n]*$)/gm;
const META = /^([^\S\n]*<!--[^\S\n]*drey)(?=:)/gm;

export const withoutOwnMarks = (text: string): string => text.replace(FENCE, '$1 ').replace(META, '$1 ');

/** The backticks around `text`: more than any line of it has, so that none closes the fence early. */
export function fenceAround(text: string): string {
  const longest = Math.max(0, ...[...text.matchAll(/^[^\S\n]*(`{3,})[^\S\n]*$/gm)].map(([, ticks]) => ticks!.length));
  return '`'.repeat(Math.max(4, longest + 1));
}
