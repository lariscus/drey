/** How a picture of the web stands in a note, and what becomes of one that would be fetched whenever the note is opened. */
import { imagesOf } from '../link-syntax';
import type { WebPictureQuestion } from '../plugin-api/web-pictures';

/** Words of others or of a model as one line, without signs nobody sees. */
export const oneLineOf = (words: unknown, most: number): string =>
  (typeof words === 'string' ? words : '')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, most)
    .trim();

/** As plain words of a note: no sign in them does anything. */
const plain = (words: string): string => words.replace(/[\\`*_[\]<>#|~$=]/g, '\\$&');

const day = (at: Date): string => at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** The picture with the line under it: the caption, who made it, the page, the licence, the day. */
export function sourceLine(stored: string, { caption, author, licence, page, site }: Pick<WebPictureQuestion, 'caption' | 'author' | 'licence' | 'page' | 'site'>, at: Date): string {
  const address = page.replace(/[()<>\s]/g, (sign) => `%${sign.charCodeAt(0).toString(16).padStart(2, '0')}`);
  const ends = /[.!?\u2026]$/.test(caption) ? '' : '.';
  const by = author === undefined ? '' : `Photo: ${plain(author)}, `;
  return `![${caption.replace(/[\\[\]|]/g, '')}](${stored})\n\n${plain(caption)}${ends} ${by}[${plain(site)}](${address}), ${licence === undefined ? 'licence not stated on the page' : plain(licence)}, fetched ${day(at)}`;
}

/** A tag that shows something, past what stands in quotes; one with an odd quote ends at its first `>`. */
const HTML_IMAGE = /<(?:img|image|source|video|audio|embed|object|iframe|input)\b(?:(?:"[^"]{0,8000}"|'[^']{0,8000}'|[^'">]){0,8000}>|[^>]{0,8000}>)/gi;
const HTML_ADDRESS = /(?:src|srcset|poster|data|href)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
const REFERENCE = /^ {0,3}\[([^\]\n]{1,300})\]:\s*(\S+)/gm;
const ENTITIES: Readonly<Record<string, string>> = { colon: ':', sol: '/', tab: '', newline: '', amp: '&' };

/** The address as a browser reads it: entities, escapes and breaks in it hide nothing. */
const plainAddress = (address: string): string =>
  address
    .replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(colon|sol|tab|newline|amp));?/gi, (all, dec?: string, hex?: string, name?: string) => {
      const code = dec === undefined ? parseInt(hex ?? '', 16) : Number(dec);
      return name !== undefined ? ENTITIES[name.toLowerCase()]! : code <= 0x10ffff ? String.fromCodePoint(code) : all;
    })
    .replace(/^[\s<]+|\\(?=[:/])|[\t\r\n]/g, '');

const isRemote = (address: string): boolean => /^(?:https?:|[\\/]{2})/i.test(plainAddress(address));

interface Change {
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

/**
 * `after` with every image of the web that `before` did not hold as a plain link: opening the note would else ask its
 * server each time, and tell it when, and whatever the model wrote into the address.
 */
export function withoutRemotePictures(before: string, after: string): string {
  if (!/!\[|<[a-z]/i.test(after)) {
    return after;
  }
  const { images, html } = imagesOf(after);
  const isNew = ({ from, to }: Pick<Change, 'from' | 'to'>): boolean => !before.includes(after.slice(from, to));
  const asLink = ({ from }: Pick<Change, 'from'>): Change => ({ from, to: from + 1, text: '' });
  const changes = [
    ...images.filter((image) => isRemote(image.target) && isNew(image)).map(asLink),
    ...html.flatMap(({ from, to }) => htmlPictures(after.slice(from, to), from)).filter(isNew),
    ...referenced(after).filter(isNew).map(asLink),
  ].sort((a, b) => a.from - b.from);
  let out = '';
  let at = 0;
  for (const change of changes.filter((one, index) => index === 0 || one.from !== changes[index - 1]!.from)) {
    out += after.slice(at, change.from) + change.text;
    at = change.to;
  }
  return out + after.slice(at);
}

function htmlPictures(html: string, start: number): readonly Change[] {
  return [...html.matchAll(HTML_IMAGE)].flatMap((tag) => {
    const address = [...tag[0].matchAll(HTML_ADDRESS)].map(([, double, single, bare]) => double ?? single ?? bare ?? '').find(isRemote);
    const from = start + tag.index;
    return address === undefined ? [] : [{ from, to: from + tag[0].length, text: `<a href="${plainAddress(address).replace(/^\/\//, 'https://').replace(/["<>\s].*$/s, '')}">picture</a>` }];
  });
}

/** The images whose address stands elsewhere in the note (`![alt][name]`), where it is one of the web. */
function referenced(text: string): readonly Pick<Change, 'from' | 'to'>[] {
  const names = new Set([...text.matchAll(REFERENCE)].filter(([, , address]) => isRemote(address!)).map(([, name]) => name!.trim().toLowerCase()));
  if (names.size === 0) {
    return [];
  }
  return [...text.matchAll(/!\[([^\]\n]{0,1000})\](?:\[([^\]\n]{0,300})\])?(?!\()/g)]
    .filter(([, alt, name]) => names.has((name || alt)!.trim().toLowerCase()))
    .map((found) => ({ from: found.index, to: found.index + found[0].length }));
}
