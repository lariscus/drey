import { GFM, Subscript, Superscript, parser, type MarkdownConfig, type MarkdownParser } from '@lezer/markdown';
import type { Tree } from '@lezer/common';
import { linkGrammar } from './markdown/link-grammar';
import { linkTarget } from './markdown/link-target';
import { parseLongInline } from './markdown/long-inline';
import { extractWikilinks, type WikilinkOccurrence } from './wikilinks';
import { frontmatterEnd } from './frontmatter-end';

/**
 * Where a note's links stand, read with the editor's own grammar: what the
 * editor draws as code or a comment holds no link, and what it offers to open
 * is one (`libs/markdown-surface/src/link-parity.spec.ts` holds both together).
 *
 * One difference on purpose: a link in a `==highlight==` counts, which the
 * PDF export draws as a link and the editor does not offer to open.
 */
export interface Span {
  readonly from: number;
  readonly to: number;
}

export interface LinkSyntax {
  /** The note at its own length, with frontmatter, code and comments blanked out. */
  readonly text: string;
  readonly wikilinks: readonly WikilinkOccurrence[];
  /** Targets as written, `<...>` included. */
  readonly targets: readonly (Span & { readonly embed: boolean })[];
  /** HTML blocks and tags. */
  readonly html: readonly Span[];
}

const COMMENT = /<!--[\s\S]*?(?:-->|$)/g;

/** Whether the text holds anything a link is made of; most notes, and most paragraphs of the others, need no closer look. */
const MAY_LINK = /\]\(|\]:|\[\[|<(?:a|img)\s/i;

/**
 * What no link depends on is not looked for: that saves time, and a hard break
 * in a long run of spaces would take the square of its length.
 */
const reading: MarkdownConfig = { remove: ['HardBreak', 'Entity', 'Emphasis', 'Strikethrough', 'TaskList'] };

/** From this length on a paragraph, heading or cell is read by the loop for long ones. */
const LONG = 4096;

function readingGrammar(): MarkdownParser {
  const grammar = parser.configure([GFM, Subscript, Superscript, ...linkGrammar, reading]);
  const whole = grammar.parseInline.bind(grammar);
  grammar.parseInline = (text, offset) => {
    if (!MAY_LINK.test(text)) {
      return [];
    }
    return text.length <= LONG ? whole(text, offset) : parseLongInline(grammar, text, offset);
  };
  return grammar;
}

const grammar = readingGrammar();

/** The note as the grammar of links reads it: every block, and what is written like a link or an image in it. */
export const noteTree = (content: string): Tree => grammar.parse(content);

const NONE: Omit<LinkSyntax, 'text'> = { wikilinks: [], targets: [], html: [] };

/** `text` with the spans blanked, at its own length. Spans come in document order. */
function blanked(text: string, spans: readonly Span[]): string {
  let out = '';
  let at = 0;
  for (const { from, to } of spans) {
    if (to > at) {
      out += text.slice(at, Math.max(from, at)) + ' '.repeat(to - Math.max(from, at));
      at = to;
    }
  }
  return out + text.slice(at);
}

/** Answers whether a position lies in one of the spans, for positions that only grow. */
function inside(spans: readonly Span[]): (at: number) => boolean {
  let next = 0;
  return (at) => {
    while (next < spans.length && spans[next].to <= at) {
      next++;
    }
    return next < spans.length && spans[next].from <= at;
  };
}

interface Found {
  readonly closed: Span[];
  readonly targets: { from: number; to: number; embed: boolean }[];
  readonly html: Span[];
}

function walk(source: string, bodyFrom: number, wikis: readonly WikilinkOccurrence[]): Found {
  const found: Found = { closed: bodyFrom === 0 ? [] : [{ from: 0, to: bodyFrom }], targets: [], html: [] };
  const inWiki = inside(wikis.map(({ index, length }) => ({ from: index, to: index + length })));
  grammar.parse(source).iterate({
    enter: ({ name, from, to, node }) => {
      if (/Code|Comment/.test(name)) {
        found.closed.push({ from, to });
        return false;
      }
      if (to <= bodyFrom) {
        return name === 'Document';
      }
      if (name === 'HTMLBlock' || name === 'HTMLTag') {
        found.html.push({ from, to });
        for (const comment of name === 'HTMLBlock' ? source.slice(from, to).matchAll(COMMENT) : []) {
          found.closed.push({ from: from + comment.index, to: from + comment.index + comment[0].length });
        }
        return false;
      }
      const embed = name === 'Image';
      const link = name === 'Link' || name === 'LinkReference';
      const hidden = embed ? source.startsWith('![[', from) : link && inWiki(from);
      const url = (embed || link) && !hidden ? linkTarget(node, (start, end) => source.slice(start, end)) : null;
      if (url !== null) {
        found.targets.push({ from: url.from, to: url.to, embed });
      }
      return true;
    },
  });
  return found;
}

/** Every image with a target of its own, and that target as written; `closed`: code and comments, which hold none. */
export function imagesOf(content: string): { readonly images: readonly (Span & { readonly target: string })[]; readonly closed: readonly Span[] } {
  const closed: Span[] = [];
  const images: (Span & { target: string })[] = [];
  grammar.parse(content.replace(/\r(?=\n)/g, ' ')).iterate({
    enter: ({ name, from, to, node }) => {
      if (/Code|Comment/.test(name)) {
        closed.push({ from, to });
        return false;
      }
      const url = name === 'Image' ? linkTarget(node, (start, end) => content.slice(start, end)) : null;
      if (url !== null) {
        images.push({ from, to, target: content.slice(url.from, url.to) });
      }
      return true;
    },
  });
  return { images, closed };
}

export function linkSyntaxOf(content: string): LinkSyntax {
  const bodyFrom = frontmatterEnd(content);
  if (!MAY_LINK.test(content)) {
    return { text: content, ...NONE };
  }
  // The grammar knows only \n; a space in place of the \r keeps every position.
  const source = content.replace(/\r(?=\n)/g, ' ');
  const wikis = extractWikilinks(source);
  const { closed, targets, html } = walk(source, bodyFrom, wikis);
  const isClosed = inside(closed);
  return {
    text: blanked(content, closed),
    wikilinks: wikis.filter(({ index }) => !isClosed(index)),
    targets,
    html,
  };
}
