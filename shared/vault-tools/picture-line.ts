/** How a picture of the web stands in a note. */
import type { WebPictureQuestion } from '../plugin-api/web-pictures';

/** Words of others or of a model as one line, without signs nobody sees. */
export const oneLineOf = (words: unknown, most: number): string =>
  (typeof words === 'string' ? words : '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, most)
    .trim();

/** What an editor makes a link of, or a picture, wherever it stands. */
const ADDRESS = /\(?(?:[a-z][a-z0-9+.-]*:\/\/\S*|\bwww\.\S+|(?:mailto:|xmpp:)?[^\s@<>()]+@[^\s@]+\.[^\s@]+)/gi;

/** The model's words for the picture: what it shows, and no address, which would be a link nobody chose. */
export const captionOf = (words: unknown, most: number): string => oneLineOf(oneLineOf(words, 10 * most).replace(ADDRESS, ' '), most);

/** As plain words of a note: no sign in them does anything, no `!name` calls the Assistant and no `#word` is a tag. */
const plain = (words: string): string =>
  words
    .replace(/[\\`*_[\]<>#|~$=^{}]|!(?=\S)|&(?=#|\w+;)/g, '\\$&')
    .replace(/^[-+]/, '\\$&')
    .replace(/^(\d+)([.)])/, '$1\\$2');

/** The same where a backslash would be read aloud: between the brackets of the picture. */
const bare = (words: string): string =>
  words
    .replace(/[\\`*_[\]<>#|~$=^{}]|!(?=\S)|&(?=#|\w+;)/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** The day as the card and the note name it. */
export const dayOf = (at: Date): string => at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** The picture with the line under it: the caption, who made it, the page, the licence, the day. */
export function sourceLine(stored: string, { caption, author, licence, page, site, fetched }: Pick<WebPictureQuestion, 'caption' | 'author' | 'licence' | 'page' | 'site' | 'fetched'>): string {
  const address = page.replace(/[()<>\s]/g, (sign) => `%${sign.charCodeAt(0).toString(16).padStart(2, '0')}`);
  const ends = /[.!?\u2026]$/.test(caption) ? '' : '.';
  const by = author === undefined ? '' : `By ${plain(author)}, `;
  return `![${bare(caption)}](${stored})\n\n${plain(caption)}${ends} ${by}[${plain(site)}](${address}), ${licence === undefined ? 'licence not stated on the page' : plain(licence)}, fetched ${fetched}`;
}
