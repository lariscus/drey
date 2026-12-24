/**
 * The editor's extended-Markdown grammar (the Lezer half of the dialect):
 * `==highlight==`, `$…$` / `$$…$$` math, `[^footnote]` references and
 * definitions, and the curated `:emoji:` shortcodes. Subscript and
 * superscript need nothing here — `markdownLanguage` already carries
 * @lezer/markdown's `Subscript`/`Superscript` parsers; the conceal layer
 * renders them.
 *
 * The same shapes parse in markdown-it (`shared/markdown/
 * markdown-it-extended.ts`) for table cells, HTML regions and the PDF
 * export — the suites pin the overlap. Block constructs without grammar
 * pressure (callout boxes are blockquotes; `$$` display blocks could not
 * share the fence machinery) are scanned textually by the render layers
 * instead.
 *
 * The built-in `Emoji` inline parser is removed at the surface
 * (any `name:` matched — timestamps like `00:03:48` lit up as `:03:`);
 * `CuratedEmoji` below re-adds the node with a known-names lookup
 * (`shared/markdown/emoji.ts`), so only real shortcodes ever match.
 *
 * The parts that decide whether brackets are a link live in
 * `shared/markdown/link-grammar.ts`: a rename reads links with them too.
 */
import type { Tree } from '@lezer/common';
import { styleTags, Tag, tags as t } from '@lezer/highlight';
import type { InlineContext, MarkdownConfig } from '@lezer/markdown';
import { emojiFor } from '../../../shared/markdown/emoji';
import { fencedLineFlags } from '../../../shared/markdown/fences';
import { linkGrammar } from '../../../shared/markdown/link-grammar';

/** `==marked==` — obsidian highlight, one line, nests inline content. */
function parseHighlight(cx: InlineContext, next: number, pos: number): number {
  if (next !== 61 /* '=' */ || cx.char(pos + 1) !== 61) {
    return -1;
  }
  const elts = [cx.elt('HighlightMark', pos, pos + 2)];
  for (let i = pos + 2; i < cx.end; i++) {
    const c = cx.char(i);
    if (c === 61 && cx.char(i + 1) === 61) {
      if (i === pos + 2) {
        return -1; // `====` — empty content
      }
      return cx.addElement(
        cx.elt('Highlight', pos, i + 2, elts.concat(cx.elt('HighlightMark', i, i + 2))),
      );
    }
    if (c === 92 /* '\\' */) {
      elts.push(cx.elt('Escape', i, i + 2));
      i++;
      continue;
    }
    if (c === 10 /* '\n' */) {
      return -1; // inline highlight stays on one line
    }
  }
  return -1;
}

/** `:name:` — only curated GitHub names ever match. */
function parseCuratedEmoji(cx: InlineContext, next: number, pos: number): number {
  if (next !== 58 /* ':' */) {
    return -1;
  }
  const match = /^[a-zA-Z0-9_+-]+:/.exec(cx.slice(pos + 1, cx.end));
  if (match === null || emojiFor(match[0].slice(0, -1)) === null) {
    return -1;
  }
  return cx.addElement(cx.elt('Emoji', pos, pos + 1 + match[0].length));
}

/**
 * A list marker's own tag (req-361), so Source mode can colour it apart
 * from the other syntax marks. A sub-tag of `processingInstruction`: every
 * style that knows only the parent still matches it, unchanged.
 */
export const listMarkTag = Tag.define(t.processingInstruction);

/**
 * The one extension list the Markdown surface adds to
 * `markdownLanguage` (alongside `remove: ['Emoji']`).
 */
export const extendedMarkdown: MarkdownConfig[] = [
  { props: [styleTags({ ListMark: listMarkTag })] },
  {
    defineNodes: [
      { name: 'Highlight', style: t.special(t.strong) },
      { name: 'HighlightMark', style: t.processingInstruction },
    ],
    parseInline: [{ name: 'DreyHighlight', parse: parseHighlight }],
  },
  {
    // `Emoji` is already defined by the base grammar (the removed
    // parser's node spec stays); only the parser is new.
    parseInline: [{ name: 'DreyEmoji', parse: parseCuratedEmoji }],
  },
  ...linkGrammar,
];

/** Labels of the definitions in document order (fence-aware: a `[^x]:` inside a code fence is code). */
function footnoteDefinitions(text: string): string[] {
  const labels = new Set<string>();
  const lines = text.split('\n');
  const fenced = fencedLineFlags(lines);
  lines.forEach((line, i) => {
    const def = fenced[i] ? null : /^\s{0,3}\[\^([^\]\n]+)\]:/.exec(line);
    if (def !== null) {
      labels.add(def[1]!);
    }
  });
  return [...labels];
}

const numbered = new WeakMap<Tree, Map<string, number>>();

/**
 * Footnote numbers by label, as the PDF export and GitHub give them: by the first mark in the text; a
 * definition nothing marks comes after those. The marks are the tree's, so code and comments hold none.
 * The definitions are a line scan of the whole text: they often stand far below what is parsed, while
 * the marks before what is on screen are always parsed. Kept per tree: every selection change asks again.
 */
export function footnoteNumbers(text: string, tree: Tree): Map<string, number> {
  const kept = numbered.get(tree);
  if (kept !== undefined) {
    return kept;
  }
  const defined = footnoteDefinitions(text);
  const known = new Set(defined);
  const numbers = new Map<string, number>();
  const take = (label: string): void => {
    if (!numbers.has(label)) {
      numbers.set(label, numbers.size + 1);
    }
  };
  if (known.size > 0) {
    tree.iterate({
      enter: ({ name, from, to }) => {
        const label = name === 'FootnoteRef' ? text.slice(from + 2, to - 1) : null;
        if (label !== null && known.has(label)) {
          take(label);
        }
      },
    });
  }
  defined.forEach(take);
  numbered.set(tree, numbers);
  return numbers;
}
