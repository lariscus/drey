/**
 * The part of the editor's dialect that decides whether brackets are a link:
 * math (no link inside), bracketed colour spans and footnotes. The editor
 * (`libs/markdown-surface/src/markdown-extensions.ts`) and the scan of a
 * rename (`shared/link-scan.ts`) build their grammar from it, so both see
 * the same links.
 */
import { tags as t } from '@lezer/highlight';
import type { BlockContext, DelimiterType, InlineContext, LeafBlock, Line, MarkdownConfig } from '@lezer/markdown';
import { scanBracketedSpan } from './color-span';

/** The `[` of a bracketed span, matched eagerly by its `]{…}` (req-432). */
const SpanStart: DelimiterType = {};

/**
 * `[text]{.red}` — a Pandoc bracketed span (req-432). The `[` becomes a
 * delimiter only when the scan finds its `]` followed by an attribute
 * block on the same line, so links, wikilinks, footnotes and task boxes
 * never start one; the content between is parsed as ordinary inline
 * Markdown (a link or bold inside a span stays one).
 */
function parseSpanOpen(cx: InlineContext, next: number, pos: number): number {
  if (next !== 91 /* '[' */ || scanBracketedSpan(cx.slice(pos, cx.end), 0) === null) {
    return -1;
  }
  return cx.addDelimiter(SpanStart, pos, pos + 1, true, false);
}

function parseSpanClose(cx: InlineContext, next: number, pos: number): number {
  if (next !== 93 /* ']' */) {
    return -1;
  }
  const index = cx.findOpeningDelimiter(SpanStart);
  const opener = index === null ? null : cx.getDelimiterAt(index);
  if (index === null || opener === null) {
    return -1;
  }
  const span = scanBracketedSpan(cx.slice(opener.from, cx.end), 0);
  if (span === null || opener.from + span.close !== pos) {
    return -1;
  }
  const end = opener.from + span.end;
  const content = cx.takeContent(index);
  return cx.addElement(
    cx.elt('ColorSpan', opener.from, end, [
      cx.elt('ColorSpanMark', opener.from, opener.from + 1),
      ...content,
      cx.elt('ColorSpanMark', pos, end),
    ]),
  );
}

/**
 * `$x^2$` (inline) and `$$E=mc^2$$` (display, same line). Multi-line `$$`
 * display math is the `MathBlock` block below. Opening `$` never precedes
 * whitespace, closing `$` never follows it — "costs $5 and $6" stays
 * prose because the run ends in a space.
 */
function parseInlineMath(cx: InlineContext, next: number, pos: number): number {
  if (next !== 36 /* '$' */) {
    return -1;
  }
  const display = cx.char(pos + 1) === 36;
  const start = pos + (display ? 2 : 1);
  const first = cx.char(start);
  if (start >= cx.end || first === 10 || (!display && (first === 32 || first === 36))) {
    return -1;
  }
  for (let i = start; i < cx.end; i++) {
    const c = cx.char(i);
    if (c === 36) {
      if (display && cx.char(i + 1) !== 36) {
        continue; // lone `$` inside display math
      }
      if (i === start || (!display && cx.char(i - 1) === 32)) {
        return -1; // empty, or a single-`$` closer after a space
      }
      return cx.addElement(cx.elt('InlineMath', pos, i + (display ? 2 : 1)));
    }
    if (c === 10 /* '\n' */) {
      return -1; // both inline shapes stay on one line
    }
  }
  return -1;
}

/** A `[^label]` reference (the label: no `]`, non-empty, no newline). */
function parseFootnoteRef(cx: InlineContext, next: number, pos: number): number {
  if (next !== 91 /* '[' */ || cx.char(pos + 1) !== 94 /* '^' */) {
    return -1;
  }
  const match = /^[^\]\n]+\]/.exec(cx.slice(pos + 2, cx.end));
  if (match === null) {
    return -1;
  }
  return cx.addElement(cx.elt('FootnoteRef', pos, pos + 2 + match[0].length));
}

/** How many composite blocks (quotes, list items) the line continues; the types leave it out. */
function depthOf(line: Line): number {
  return (line as unknown as { depth: number }).depth;
}

/** A `$$`-only line (the opener/closer of a math display block). */
function isOpenMathLine(line: Line): boolean {
  return line.text.slice(line.pos).trim() === '$$';
}

/** A complete one-line display block: `$$ x = 1 $$`. */
const MATH_BLOCK_SINGLE = /^\$\$.+\$\$$/;

function startsMathBlock(line: Line): boolean {
  return MATH_BLOCK_SINGLE.test(line.text.slice(line.pos).trim()) || isOpenMathLine(line);
}

/**
 * A display block, by the one rule the PDF's `mathBlockRule` follows too: from a `$$` line to the next
 * `$$` line, and without one to the end of the paragraph, so a forgotten closer costs no more than that.
 * A blank line ends it either way: TeX allows none in display math. Inside, no line starts anything else.
 */
function parseMathBlock(cx: BlockContext, line: Line): boolean {
  if (!startsMathBlock(line)) {
    return false;
  }
  const from = cx.lineStart + line.pos;
  let to = cx.lineStart + line.text.length;
  const marks: ReturnType<BlockContext['elt']>[] = [];
  let open = isOpenMathLine(line);
  while (cx.nextLine() && open && depthOf(line) >= cx.depth && line.pos < line.text.length) {
    // The quote's `>` in front of a line inside one.
    marks.push(...(line.markers as unknown as ReturnType<BlockContext['elt']>[]));
    to = cx.lineStart + line.text.length;
    open = !isOpenMathLine(line);
  }
  cx.addElement(cx.elt('MathBlock', from, to, marks));
  return true;
}

/** `[^label]: text` — a footnote definition; continuation lines join the
 * paragraph the way plain paragraphs absorb them. */
class FootnoteDefParser {
  nextLine(): boolean {
    return false;
  }

  finish(cx: BlockContext, leaf: LeafBlock): boolean {
    cx.addLeafElement(leaf, cx.elt('FootnoteDef', leaf.start, leaf.start + leaf.content.length));
    return true;
  }
}

const FOOTNOTE_DEF = /^\[\^[^\]\n]+\]:/;

/** See the head of this file. */
export const linkGrammar: MarkdownConfig[] = [
  {
    defineNodes: [
      { name: 'InlineMath', style: t.special(t.monospace) },
      { name: 'MathBlock', block: true, style: t.special(t.monospace) },
    ],
    parseInline: [{ name: 'DreyMath', parse: parseInlineMath }],
    parseBlock: [
      {
        name: 'DreyMathBlock',
        before: 'Blockquote',
        parse: parseMathBlock,
        // A `$$` line interrupts a paragraph the way a fence does.
        endLeaf: (_, line) => startsMathBlock(line),
      },
    ],
  },
  {
    defineNodes: [
      { name: 'ColorSpan' },
      { name: 'ColorSpanMark', style: t.processingInstruction },
    ],
    // Before the built-in Link parsers: `[` would open a link, `]` would close one.
    parseInline: [
      { name: 'DreySpanOpen', parse: parseSpanOpen, before: 'Link' },
      { name: 'DreySpanClose', parse: parseSpanClose, before: 'LinkEnd' },
    ],
  },
  {
    defineNodes: [
      { name: 'FootnoteRef', style: t.link },
      { name: 'FootnoteDef', block: true, style: t.content },
    ],
    // Before the built-in Link parser — otherwise `[` starts a link
    // delimiter and `[^1]` parses as a (shortcut) Link node.
    parseInline: [{ name: 'DreyFootnoteRef', parse: parseFootnoteRef, before: 'Link' }],
    parseBlock: [
      {
        name: 'DreyFootnoteDef',
        // Before LinkReference: `[^x]: …` must never read as a reference.
        before: 'LinkReference',
        leaf(_, leaf) {
          return FOOTNOTE_DEF.test(leaf.content) ? new FootnoteDefParser() : null;
        },
      },
    ],
  },
];
