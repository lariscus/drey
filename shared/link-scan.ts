import { linkSyntaxOf, type LinkSyntax } from './link-syntax';
import { encodeLinkPath, linkPathPart } from './vault-link';
import { NOTE_FILE, type WikilinkOccurrence } from './wikilinks';

/**
 * Finds the references of a note and exchanges their targets: the reading
 * half of the link-keeping rename (ADR-0059), shared with the renderer,
 * which puts the same exchanges into the text of an open tab.
 *
 * Where a reference stands is read with the editor's grammar (`link-syntax.ts`).
 */

/**
 * `wikilink` `[[x]]`, `wiki-embed` `![[x]]`, `embed` `![](x)`, `html` an
 * `<img src>`; `link` is everything a click follows as a Markdown link:
 * `[words](x)`, `[ref]: x` and `<a href>`.
 */
export type LinkKind = 'wikilink' | 'wiki-embed' | 'embed' | 'html' | 'link';

export interface LinkRef {
  readonly kind: LinkKind;
  /** The target's own text: for a link the path without `#...` and `?...`. */
  readonly target: string;
  /** The span of `target` in the text. */
  readonly from: number;
  readonly to: number;
  /** Written in `<...>` or in quotes, where spaces stand as they are. */
  readonly bracketed: boolean;
  /** A wiki link's parts. */
  readonly wiki?: WikilinkOccurrence;
}

/** One exchange: every reference of this kind with this target gets `text`. */
export interface LinkReplacement {
  readonly kind: LinkKind;
  readonly bracketed: boolean;
  readonly target: string;
  readonly text: string;
  /**
   * Set when `[[...]]` cannot hold the new name (`C#`): the wiki link becomes
   * a Markdown link to `text`, with these words unless it has its own.
   */
  readonly label?: string;
}

/** Attributes are looked for in the first 2,000 characters of a tag: a line of unclosed tags stays quick to read. */
const HTML_TARGET = /<(img|a)\b[^>\n]{0,2000}?\s(?:src|href)\s*=\s*(?:"([^"\n]*)"|'([^'\n]*)')/gi;

function refOf(kind: LinkKind, raw: string, rawFrom: number, bracketed: boolean): LinkRef | null {
  const text = raw.trim();
  const target = kind === 'link' ? linkPathPart(text) : text;
  if (target === null || target === '' || target.startsWith('#')) {
    return null;
  }
  const from = rawFrom + raw.length - raw.trimStart().length;
  return { kind, target, from, to: from + target.length, bracketed };
}

function markdownRefs({ text, targets }: LinkSyntax): (LinkRef | null)[] {
  return targets.map(({ from, to, embed }) => {
    const raw = text.slice(from, to);
    const bracketed = raw.length > 1 && raw.startsWith('<') && raw.endsWith('>');
    return refOf(embed ? 'embed' : 'link', bracketed ? raw.slice(1, -1) : raw, bracketed ? from + 1 : from, bracketed);
  });
}

function wikiRefs({ text, wikilinks }: LinkSyntax): LinkRef[] {
  return wikilinks
    .filter((wiki) => wiki.target !== '')
    .map((wiki) => {
      const from = wiki.index + 2;
      const kind = text[wiki.index - 1] === '!' ? 'wiki-embed' : 'wikilink';
      return { kind, target: wiki.target, from, to: from + wiki.rawTargetLength, bracketed: false, wiki };
    });
}

function htmlRefs({ text, html }: LinkSyntax): (LinkRef | null)[] {
  return html.flatMap((block) =>
    [...text.slice(block.from, block.to).matchAll(HTML_TARGET)].map((m) => {
      const raw = m[2] ?? m[3] ?? '';
      const at = block.from + m.index + m[0].lastIndexOf(raw);
      return refOf(m[1].toLowerCase() === 'a' ? 'link' : 'html', raw, at, true);
    }),
  );
}

/** Every reference in `content`, in document order. */
export function scanLinks(content: string): LinkRef[] {
  const syntax = linkSyntaxOf(content);
  return [...markdownRefs(syntax), ...wikiRefs(syntax), ...htmlRefs(syntax)]
    .filter((ref) => ref !== null)
    .sort((x, y) => x.from - y.from);
}

const keyOf = (ref: Pick<LinkRef, 'kind' | 'bracketed' | 'target'>): string => `${ref.kind}|${String(ref.bracketed)}|${ref.target}`;

/** `[words](target)`, the brackets of the words escaped. */
export function markdownLinkText(words: string, target: string): string {
  return `[${words.replace(/[[\]]/g, '\\$&')}](${target})`;
}

/** The text and span that take a reference's place. */
function exchange(ref: LinkRef, by: LinkReplacement): { from: number; to: number; text: string } {
  const { wiki } = ref;
  if (by.label === undefined || wiki === undefined) {
    return { from: ref.from, to: ref.to, text: by.text };
  }
  const anchor = wiki.anchor === null ? '' : `#${encodeLinkPath(wiki.anchor, false)}`;
  // Markdown shows a picture or a PDF in place, but no note: its embed becomes a plain link.
  const dropsMark = ref.kind === 'wiki-embed' && NOTE_FILE.test(by.text);
  return {
    from: dropsMark ? wiki.index - 1 : wiki.index,
    to: wiki.index + wiki.length,
    text: markdownLinkText(wiki.alias ?? by.label, by.text + anchor),
  };
}

/** Puts the exchanges into `content` and leaves everything else as it is. */
export function replaceLinks(content: string, replacements: readonly LinkReplacement[]): { content: string; links: number } {
  const byKey = new Map(replacements.map((entry) => [keyOf(entry), entry]));
  let out = '';
  let cursor = 0;
  let links = 0;
  for (const ref of scanLinks(content)) {
    const by = byKey.get(keyOf(ref));
    if (by === undefined || ref.from < cursor) {
      continue;
    }
    const { from, to, text } = exchange(ref, by);
    out += content.slice(cursor, from) + text;
    cursor = to;
    links++;
  }
  return { content: out + content.slice(cursor), links };
}
