/**
 * The tags and the text of a page, read once from front to end: a page of anybody must not cost a search to its end for
 * each tag it opens. It judges nothing and builds no tree.
 */

/** A tag longer than this is no tag. */
const MOST_TAG = 8000;
const NAMED: Readonly<Record<string, string>> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', copy: '©', ndash: '–', mdash: '\u2014' };
/** What stands in these is no page at all, whatever it looks like. */
const NO_PAGE = new Set(['script', 'style', 'template', 'iframe']);
/** What stands between these is no text of the page. */
const HIDDEN = new Set(['script', 'style', 'noscript', 'template', 'svg', 'iframe', 'head']);

export const decoded = (text: string): string =>
  text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|quot|apos|lt|gt|nbsp|copy|ndash|mdash));/gi, (all, dec?: string, hex?: string, name?: string) => {
    const code = dec === undefined ? parseInt(hex ?? '', 16) : Number(dec);
    return name === undefined ? (code <= 0x10ffff ? String.fromCodePoint(code) : all) : NAMED[name.toLowerCase()]!;
  });

export interface PageTag {
  readonly name: string;
  readonly closes: boolean;
  /** What stands in it after its name. */
  readonly inside: string;
}

/** The end of the tag that opens at `from`, past what stands in quotes; -1: it has none. */
function endOf(html: string, from: number): number {
  let quote = '';
  for (let at = from; at < html.length && at < from + MOST_TAG; at++) {
    const one = html[at]!;
    if (quote !== '') {
      quote = one === quote ? '' : quote;
    } else if (one === '>') {
      return at;
    } else if ((one === '"' || one === "'") && html[at - 1] === '=') {
      quote = one;
    }
  }
  return -1;
}

/** The tag that opens at `open`, and where it ends; null: there is none. */
function tagAt(html: string, open: number): { readonly tag: PageTag; readonly end: number } | null {
  const name = /^<(\/?)([a-z][a-z0-9-]{0,40})/i.exec(html.slice(open, open + 45));
  const end = name === null ? -1 : endOf(html, open + name[0].length);
  return name === null || end < 0 ? null : { tag: { name: name[2]!.toLowerCase(), closes: name[1] === '/', inside: html.slice(open + name[0].length, end) }, end };
}

/** Every tag of a page and the text between them, in their order; the text of scripts and the like is left out. */
export function* partsOf(html: string): Generator<PageTag | string> {
  let hidden = '';
  let from = 0;
  while (from < html.length) {
    const open = html.indexOf('<', from);
    if (open < 0) {
      break;
    }
    if (open > from && hidden === '') {
      yield html.slice(from, open);
    }
    if (html.startsWith('<!--', open)) {
      const end = html.indexOf('-->', open + 4);
      from = end < 0 ? html.length : end + 3;
      continue;
    }
    const found = tagAt(html, open);
    if (found === null) {
      from = open + 1;
      continue;
    }
    const { tag, end } = found;
    from = end + 1;
    if (!NO_PAGE.has(hidden)) {
      yield tag;
    }
    hidden = hiddenAfter(hidden, tag);
  }
  if (from < html.length && hidden === '') {
    yield html.slice(from);
  }
}

/** Which of {@link HIDDEN} the page is in after the tag. A page may leave out the end of its head. */
function hiddenAfter(hidden: string, { name, closes }: PageTag): string {
  if (hidden === '' || (hidden === 'head' && NO_PAGE.has(name))) {
    return !closes && HIDDEN.has(name) ? name : hidden;
  }
  return (closes && name === hidden) || (hidden === 'head' && name === 'body') ? '' : hidden;
}

/** What the tag says under `name`, null where it does not. */
export function attribute({ inside }: PageTag, name: string): string | null {
  const found = new RegExp(`(?:^|[\\s"'])${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(inside);
  return found === null ? null : decoded((found[1] ?? found[2] ?? found[3] ?? '').trim());
}
