/** Lines of an iCalendar file (RFC 5545): how a text stands in one, and how a long one is folded and read again. */

const MOST_OCTETS = 75;
const octets = (text: string): number => new TextEncoder().encode(text).length;

/** A text value: what separates values is escaped, a line break is written as `\n`, other control characters go. */
export function escapeText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex -- RFC 5545, 3.3.11: a text holds no control character but a tab
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '')
    .replace(/[\\;,]/g, '\\$&')
    .replace(/\n/g, '\\n');
}

export const unescapeText = (value: string): string => value.replace(/\\(.)/g, (_all, sign: string) => (/n/i.test(sign) ? '\n' : sign));

/** A line in pieces of at most 75 octets, never within a character; each after the first begins with a space. */
export function foldLine(line: string): string {
  const pieces: string[] = [];
  let piece = '';
  let size = 0;
  for (const sign of line) {
    const more = octets(sign);
    if (size + more > MOST_OCTETS) {
      pieces.push(piece);
      piece = ' ';
      size = 1;
    }
    piece += sign;
    size += more;
  }
  return [...pieces, piece].join('\n');
}

/** The lines of a file, each whole again. */
export const unfoldedLines = (text: string): string[] => text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n');
