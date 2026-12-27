/** The addresses in a result (ADR-0176): each is one the run opened, letter by letter as the grammar reads it, or a note. */
import type { SyntaxNodeRef, Tree } from '@lezer/common';

/** The address as a browser writes it; null when it is none of the web. */
function hrefOf(address: string): string | null {
  try {
    const url = new URL(address);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

/** One address as it is compared: without the part of the page; null when it is none of the web. */
export const pageKey = (address: string): string | null => hrefOf(address)?.replace(/#.*$/s, '') ?? null;

/** What an opened address lets a result link to: the page, and the part of it that was named. */
export const openedBy = (address: string): readonly string[] => [pageKey(address), hrefOf(address)].filter((one) => one !== null);

/** The run opened this address; `part`: its page, but not with this part of it, which could carry words of the note. */
function judge(address: string, pages: ReadonlySet<string>): 'opened' | 'part' | 'strange' {
  const href = hrefOf(address);
  if (href !== null && pages.has(href)) {
    return 'opened';
  }
  const key = pageKey(address);
  return key !== null && pages.has(key) ? 'part' : 'strange';
}

const bare = (address: string): string => address.replace(/^<|>$/g, '');
const inLink = ({ node }: SyntaxNodeRef): boolean => node.parent?.name === 'Link' || node.parent?.name === 'Image';

/** A target without a scheme that stays among the notes: no share, no root, nothing in disguise. */
function isNote(target: string): boolean {
  let plain: string;
  try {
    plain = decodeURIComponent(target);
  } catch {
    return false;
  }
  return !/^[/\\]|\\|&[#a-z0-9]+;|[\u0000-\u001f]/i.test(plain) && !/^(?:[a-z][a-z0-9+.-]*:|www\.)/i.test(plain.trim());
}

/** The text without the part of a page that nobody opened: the link then leads to the page. */
export function withoutParts(text: string, tree: Tree, pages: ReadonlySet<string>): string {
  const cuts: [number, number][] = [];
  tree.iterate({
    enter: ({ name, from, to }) => {
      const address = text.slice(from, to);
      if (name === 'URL' && judge(address, pages) === 'part') {
        cuts.push([from + address.indexOf('#'), to]);
      }
    },
  });
  return cuts.reduceRight((left, [from, to]) => left.slice(0, from) + left.slice(to), text);
}

/** A mail address alone: it opens nothing, and nothing hangs on it. */
const MAIL = /^[^\s@/:?&=]+@[^\s@/:?&=]+$/;
/** What may stand right behind an address in a sentence; anything else could be read as more of it. */
const AFTER = /^[)\]}>.,;:!?"'*_~`|\\…»“”’]*$/;
/** What looks like an address, wherever it stands; the grammar reads none in code. */
const LOOKS = /(?:[a-z][a-z0-9+.-]*:\/\/|www\.)\S*/gi;

/** Where a `[[link]]` leads, up to its alias; a table writes the pipe before that with a backslash. */
const WIKILINK = /\[\[((?:[^\]|\\\n]|\\(?!\|))*)/g;

/** A `[[link]]` that touches the stretch, also one whose brackets stand around it, and names no note. */
function strangeWikilink({ text, from, to }: Stretch): string | null {
  const start = text.lastIndexOf('\n', from - 1) + 1;
  for (const { 0: whole, 1: target, index } of text.slice(start, to).matchAll(WIKILINK)) {
    if (start + index + whole.length > from && !isNote(target!)) {
      return target!;
    }
  }
  return null;
}

export interface Stretch {
  readonly text: string;
  readonly tree: Tree;
  readonly from: number;
  readonly to: number;
}

/** The addresses that touch a stretch of a note: the first that must not stand there, and whether an opened one does. */
export function addressesIn(stretch: Stretch, pages: ReadonlySet<string>): { readonly strange: string | null; readonly source: boolean } {
  const { text, tree, from, to } = stretch;
  const seen: { readonly from: number; readonly to: number }[] = [];
  let strange = strangeWikilink(stretch);
  let source = false;
  tree.iterate({
    from,
    to,
    enter: (node) => {
      if (node.name !== 'URL' || node.to <= from || node.from >= to) {
        return;
      }
      seen.push({ from: node.from, to: node.to });
      const address = bare(text.slice(node.from, node.to));
      const behind = inLink(node) ? '' : /^\S*/.exec(text.slice(node.to, Math.max(node.to, to)))![0];
      const opened = judge(address, pages) === 'opened' && AFTER.test(behind);
      source ||= opened;
      if (!opened && !(inLink(node) ? isNote(address) : MAIL.test(address))) {
        strange ??= address + behind;
      }
    },
  });
  for (const { 0: address, index } of text.slice(from, to).matchAll(LOOKS)) {
    const at = from + index;
    if (!seen.some((one) => one.from <= at && at < one.to) && judge(address.replace(/[)\]}>.,;:!?"'*_~`|\\…»“”’]+$/, ''), pages) !== 'opened') {
      strange ??= address;
    }
  }
  return { strange, source };
}
