/**
 * Who a turn's heading names (`## User`, `## Assistant`). An answer is headed with the assistant's name in force: the
 * shipped "Assistant", or the name of the companion a plugin brings. "Assistant" and "Pia" are read by themselves: every
 * file written so far holds one of them, or both. Any other name counts only where the turn's own `drey:` line names it
 * (`"by":"Juno"`), so that a heading inside an answer never becomes a turn.
 */
export const DEFAULT_SPEAKER = 'Assistant';

const KNOWN: ReadonlySet<string> = new Set([DEFAULT_SPEAKER, 'Pia']);

/** What a heading can carry and still be read back: letters, digits, spaces and a little punctuation. */
const PLAIN = /^[\p{L}\p{N}](?:[\p{L}\p{N} .'’-]{0,38}[\p{L}\p{N}.])?$/u;

export function isKnownSpeaker(name: string): boolean {
  return KNOWN.has(name);
}

/** The name to head an answer with; the shipped one where `name` cannot stand in a heading. */
export function speakerOf(name: string | undefined): string {
  const text = name?.trim() ?? '';
  return PLAIN.test(text) && text !== 'User' ? text : DEFAULT_SPEAKER;
}

const HEADING = /^## (User|Pia|Assistant)(?:[ ]+(?:[—–]|--|-)[ ]*(\S+))?[ \t]*$/;
const STAMP = /^(?:[ ]+(?:[—–]|--|-)[ ]*(\S+))?[ \t]*$/;
const BY = /^<!--\s*drey:\s*{"by":("(?:[^"\\]|\\.)*")/;

/** The turn a line opens, or null; `next` is the line below it. We write an em dash; a plain dash or `--` reads too, so a hand-edited note keeps its turns. */
export function turnHeading(line: string, next: string | undefined): { readonly role: 'user' | 'assistant'; readonly at: string | null } | null {
  const known = HEADING.exec(line);
  if (known !== null) {
    return { role: known[1] === 'User' ? 'user' : 'assistant', at: known[2] ?? null };
  }
  const by = line.startsWith('## ') ? BY.exec(next ?? '') : null;
  if (by === null) {
    return null;
  }
  const name = JSON.parse(by[1]) as string;
  const stamp = line.startsWith(`## ${name}`) ? STAMP.exec(line.slice(3 + name.length)) : null;
  return stamp === null ? null : { role: 'assistant', at: stamp[1] ?? null };
}
