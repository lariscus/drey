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

/** Where the tag that opens at `from` ends, past what stands in quotes, or how far was looked for its end. */
function endOf(html: string, from: number): { readonly at: number; readonly found: boolean } {
  let quote = '';
  const last = Math.min(html.length, from + MOST_TAG);
  for (let at = from; at < last; at++) {
    const one = html[at]!;
    if (quote !== '') {
      quote = one === quote ? '' : quote;
    } else if (one === '>') {
      return { at, found: true };
    } else if ((one === '"' || one === "'") && html[at - 1] === '=') {
      quote = one;
    }
  }
  return { at: last, found: false };
}

/** The tag that opens at `open`, null where there is none, and where to read on: nothing is looked at twice. */
function tagAt(html: string, open: number): { readonly tag: PageTag | null; readonly next: number } {
  const name = /^<(\/?)([a-z][a-z0-9-]{0,40})/i.exec(html.slice(open, open + 45));
  if (name === null) {
    return { tag: null, next: open + 1 };
  }
  const start = open + name[0].length;
  const { at, found } = endOf(html, start);
  return found ? { tag: { name: name[2]!.toLowerCase(), closes: name[1] === '/', inside: html.slice(start, at) }, next: at + 1 } : { tag: null, next: at };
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
    const { tag, next } = tagAt(html, open);
    from = next;
    if (tag === null) {
      continue;
    }
    yield tag;
    hidden = hiddenAfter(hidden, tag);
    if (NO_PAGE.has(hidden)) {
      from = behind(html, hidden, from);
      hidden = '';
    }
  }
  if (from < html.length && hidden === '') {
    yield html.slice(from);
  }
}

/** Where the page goes on behind the end of a script and the like: what looks like a tag in it is none. */
function behind(html: string, name: string, from: number): number {
  const end = new RegExp(`</${name}(?=[\\s/>])[^>]{0,100}>?`, 'gi');
  end.lastIndex = from;
  return end.exec(html) === null ? html.length : end.lastIndex;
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
