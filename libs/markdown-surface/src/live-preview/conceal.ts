import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { SyntaxNode } from '@lezer/common';
import { EditorState, Range, StateEffect, StateField } from '@codemirror/state';
import { Decoration, DecorationSet, EditorView, ViewPlugin, ViewUpdate } from '@codemirror/view';
import { parseCalloutMarker } from '../../../../shared/markdown/callouts';
import { emojiFor } from '../../../../shared/markdown/emoji';
import { MAP_FENCE } from '../../../../shared/place-map';
import { scanBracketedSpan, SPAN_COLORS, spanColorClass, type SpanColor } from '../../../../shared/markdown/color-span';
import { frontmatterEnd } from '../markdown-frontmatter';
import { footnoteNumbers } from '../markdown-extensions';
import { extractWikilinks } from '../wikilink';
import { fenceLang } from './fenced-code';
import { focusChanged, hasEditorFocus } from './editor-focus';
import {
  CalloutChevronWidget,
  CalloutTitleWidget,
  EmojiWidget,
  FootnoteDefMarkWidget,
  FootnoteRefWidget,
} from './extended-widgets';
import { BulletWidget, CheckboxWidget, HrWidget, NumberWidget } from './widgets';

/**
 * The concealing half of Live Preview (ADR-0009): syntax markers (`#`, `**`,
 * `` ` ``, `>`, fences, link URLs, ...) are replaced by zero-width decorations
 * -- or small widgets (bullets, checkboxes, rules) -- everywhere except where
 * the selection is. The document text itself is never touched, which is what
 * keeps the cursor navigable (requirement: arrow keys walk through rendered
 * spans): the moment the selection touches a construct's reveal scope, its
 * decorations are dropped and the raw Markdown is back.
 *
 * Reveal scopes: inline formatting reveals when the selection touches the
 * *node* (so clicking into a bold word shows its `**`); line-oriented markers
 * (headings, quotes, list bullets, rules) reveal when the selection touches
 * their *line*; a fenced-code block reveals its fences while the selection is
 * anywhere inside the block.
 *
 * Everything before `frontmatterEnd` is inert: no concealing, just a dimming
 * line class -- the YAML header is metadata, not prose.
 */

/** How long `ensureSyntaxTree` may parse before falling back to the partial tree. */
const PARSE_BUDGET_MS = 20;

/** A fence line: nothing but backticks/tildes (plus the info string on the opener). */
const CLOSING_FENCE = /^\s*(`{3,}|~{3,})\s*$/;

const quoteLine = Decoration.line({ class: 'lp-quote' });
const codeLine = Decoration.line({ class: 'lp-code' });
const codeLineFirst = Decoration.line({ class: 'lp-code lp-code-first' });
const codeLineLast = Decoration.line({ class: 'lp-code lp-code-last' });
const frontmatterLine = Decoration.line({ class: 'lp-frontmatter' });
const inlineCodeMark = Decoration.mark({ class: 'lp-inline-code' });
const taskDoneMark = Decoration.mark({ class: 'lp-task-done' });
const highlightMark = Decoration.mark({ class: 'lp-mark' });
/** req-432: one cached mark per palette colour (decorations compare by identity). */
const colorMarks = new Map<SpanColor, Decoration>(SPAN_COLORS.map((color) => [color, Decoration.mark({ class: spanColorClass(color) })]));
const subscriptMark = Decoration.mark({ class: 'lp-sub' });
const superscriptMark = Decoration.mark({ class: 'lp-sup' });
const footnoteDefLine = Decoration.line({ class: 'lp-footnote-def' });
const footnoteDefLineFirst = Decoration.line({ class: 'lp-footnote-def lp-footnote-def-first' });
const hidden = Decoration.replace({});

/** req-474: how many lists a list mark sits inside, 0 for a top-level item. */
function listDepth(mark: SyntaxNode): number {
  let depth = -1;
  for (let at: SyntaxNode | null = mark.parent; at !== null; at = at.parent) {
    if (at.name === 'BulletList' || at.name === 'OrderedList') {
      depth++;
    }
  }
  return Math.max(0, depth);
}

/** The digits of the widest number in the mark's ordered list (its last one), 1 for a bullet: the list's marker column. */
function listDigits(mark: SyntaxNode, state: EditorState): number {
  const last = mark.parent?.parent?.name === 'OrderedList' ? mark.parent.parent.lastChild?.getChild('ListMark') : null;
  return last ? Math.max(1, last.to - last.from - 1) : 1;
}

const listLines = new Map<string, Decoration>();
/** The hanging-indent line of a list item at `depth` (cached: decorations compare by identity). */
function listLine(depth: number, raw: boolean, digits = 1): Decoration {
  const key = `${depth}:${raw ? 'r' : 'w'}:${digits}`;
  let line = listLines.get(key);
  if (line === undefined) {
    line = Decoration.line({ class: raw ? 'lp-li lp-li-raw' : 'lp-li', attributes: { style: `--lp-li-depth: ${depth}${digits > 1 ? `; --lp-li-digits: ${digits}` : ''}` } });
    listLines.set(key, line);
  }
  return line;
}

const listSourceMarks = new Map<number, Decoration>();
/** The raw indentation and marker of a revealed item, held to the marker's column. */
function listSourceMark(depth: number): Decoration {
  let mark = listSourceMarks.get(depth);
  if (mark === undefined) {
    mark = Decoration.mark({ class: 'lp-li-src', attributes: { style: `--lp-li-depth: ${depth}` } });
    listSourceMarks.set(depth, mark);
  }
  return mark;
}
/** A body line of a folded callout: out of the layout (req-54). */
const foldedLine = Decoration.line({ class: 'lp-callout-folded' });
const titleTextMark = Decoration.mark({ class: 'lp-callout-title-text' });
const foldableTitleTextMark = Decoration.mark({ class: 'lp-callout-title-text lp-callout-foldable' });

/** Flips one foldable callout away from (or back to) its marker's default; the position is its first line's start. */
export const toggleCalloutFold = StateEffect.define<number>({ map: (pos, change) => change.mapPos(pos) });

/**
 * The foldable callouts (`[!TYPE]-` starts folded, `[!TYPE]+` open) the
 * reader flipped, by first-line start. View state only — the document
 * keeps its marker, the next open shows the default again (Obsidian's
 * behaviour too).
 */
export const calloutFolds = StateField.define<ReadonlySet<number>>({
  create: () => new Set<number>(),
  update(value, tr) {
    let next: Set<number> | null = null;
    if (tr.docChanged && value.size > 0) {
      next = new Set([...value].map((pos) => tr.changes.mapPos(pos)));
    }
    for (const effect of tr.effects) {
      if (effect.is(toggleCalloutFold)) {
        next ??= new Set(value);
        if (!next.delete(effect.value)) {
          next.add(effect.value);
        }
      }
    }
    return next ?? value;
  },
});

/** Where a line sits in its callout: the title line, the body's first line, the last line. */
interface CalloutLinePlace {
  readonly first: boolean;
  readonly bodyFirst: boolean;
  readonly last: boolean;
}

/**
 * Callout line decorations, cached per (family, place): the palette class
 * comes from the marker's family; the title line takes the head band
 * (`lp-callout-first`), the body's first line its top padding, the last
 * line the rounded bottom — a lone title line is all three edges.
 * Identity-cached because decorations compare by identity across rebuilds.
 */
const calloutLineCache = new Map<string, Decoration>();
function calloutLine(family: string, place: CalloutLinePlace): Decoration {
  const key = `${family}:${place.first ? 1 : 0}${place.bodyFirst ? 1 : 0}${place.last ? 1 : 0}`;
  let deco = calloutLineCache.get(key);
  if (!deco) {
    const classes = ['lp-callout', `lp-callout-${family}`];
    if (place.first) {
      classes.push('lp-callout-first');
    }
    if (place.bodyFirst) {
      classes.push('lp-callout-body-first');
    }
    if (place.last) {
      classes.push('lp-callout-last');
    }
    deco = Decoration.line({ class: classes.join(' ') });
    calloutLineCache.set(key, deco);
  }
  return deco;
}

/**
 * First line of a concealed fenced block: carries the fence's info string
 * as `data-lang`, which the theme paints as a badge on the block's right
 * (`.lp-code-first[data-lang]::after`). Cached per language -- decorations
 * are compared by identity across rebuilds.
 */
const langLineCache = new Map<string, Decoration>();
function codeLineFirstWithLang(lang: string): Decoration {
  let deco = langLineCache.get(lang);
  if (!deco) {
    deco = Decoration.line({ class: 'lp-code lp-code-first', attributes: { 'data-lang': lang } });
    langLineCache.set(lang, deco);
  }
  return deco;
}

interface ConcealOptions {
  readonly revealSelection?: boolean;
  /** `block-render.ts` draws ```map fences here; else they are code like any other. */
  readonly drawsMaps?: boolean;
}

export function concealDecorations(
  state: EditorState,
  ranges: readonly { from: number; to: number }[],
  opts: ConcealOptions = {},
): DecorationSet {
  const deco: Range<Decoration>[] = [];
  const doc = state.doc;
  const fmEnd = frontmatterEnd(state.sliceDoc());
  const folds = state.field(calloutFolds, false) ?? new Set<number>();

  // Read-only rendering (view mode) never reveals: the selection is
  // ignored entirely, so no line can "activate" and flip to raw Markdown.
  // Neither does an unfocused editor: its selection is a leftover (line 1
  // by default), so it renders like view mode until it has focus.
  const reveal = opts.revealSelection !== false && hasEditorFocus(state);
  const touches = (from: number, to: number): boolean =>
    reveal && state.selection.ranges.some((r) => r.from <= to && r.to >= from);
  const touchesLine = (pos: number): boolean => {
    const line = doc.lineAt(pos);
    return touches(line.from, line.to);
  };
  /** Extend `to` over one following space so e.g. `## ` vanishes as a unit. */
  const eatSpace = (to: number): number => (state.sliceDoc(to, to + 1) === ' ' ? to + 1 : to);
  const hide = (from: number, to: number): void => {
    if (from >= fmEnd && from < to) {
      deco.push(hidden.range(from, to));
    }
  };
  const replaceWith = (from: number, to: number, widget: Decoration): void => {
    if (from >= fmEnd) {
      deco.push(widget.range(from, to));
    }
  };

  if (fmEnd > 0) {
    for (let pos = 0; pos < fmEnd && pos <= doc.length;) {
      const line = doc.lineAt(pos);
      deco.push(frontmatterLine.range(line.from));
      pos = line.to + 1;
    }
  }

  const lastVisible = ranges.length > 0 ? ranges[ranges.length - 1].to : 0;
  const tree = ensureSyntaxTree(state, lastVisible, PARSE_BUDGET_MS) ?? syntaxTree(state);

  // Footnote numbers come from a whole-document scan (definitions may
  // live far below the viewport) — one cheap regex pass per rebuild,
  // the same whole-document cost `block-render.ts` already pays.
  const fnNumbers = footnoteNumbers(state.sliceDoc(), syntaxTree(state));

  // `[[wikilinks]]` (req-20) are scanned by regex, before the tree walk:
  // lezer-markdown parses the text between the brackets as an ordinary
  // (shortcut-reference) `Link`, whose marks must NOT be concealed here --
  // the wikilink pass below hides the outer `[[`/`]]` instead.
  const wikiSpans: { start: number; end: number; occ: ReturnType<typeof extractWikilinks>[0] }[] =
    [];
  for (const { from, to } of ranges) {
    const lineFrom = doc.lineAt(from).from;
    const lineTo = doc.lineAt(to).to;
    for (const occ of extractWikilinks(state.sliceDoc(lineFrom, lineTo))) {
      const start = lineFrom + occ.index;
      if (start >= fmEnd) {
        wikiSpans.push({ start, end: start + occ.length, occ });
      }
    }
  }
  const inWiki = (pos: number): boolean =>
    wikiSpans.some((s) => pos >= s.start && pos < s.end);

  for (const { from, to } of ranges) {
    tree.iterate({
      from,
      to,
      enter: (node) => {
        switch (node.name) {
          case 'HeaderMark': {
            // ATX `#`s (and a trailing `#` run) or a Setext underline.
            const parent = node.node.parent;
            if (parent && !touches(parent.from, parent.to)) {
              hide(node.from, parent.name.startsWith('ATXHeading') ? eatSpace(node.to) : node.to);
            }
            return;
          }
          case 'EmphasisMark':
          case 'StrikethroughMark':
          case 'HighlightMark':
          case 'ColorSpanMark':
          case 'SubscriptMark':
          case 'SuperscriptMark': {
            const parent = node.node.parent;
            if (parent && !touches(parent.from, parent.to)) {
              hide(node.from, node.to);
            }
            return;
          }
          case 'Highlight': {
            deco.push(highlightMark.range(node.from, node.to));
            return;
          }
          case 'ColorSpan': {
            // req-432: `[text]{.red}` -- the text coloured; an unknown class leaves it uncoloured.
            const color = scanBracketedSpan(state.sliceDoc(node.from, node.to), 0)?.color ?? null;
            if (color !== null) {
              deco.push(colorMarks.get(color)!.range(node.from, node.to));
            }
            return;
          }
          case 'Subscript': {
            deco.push(subscriptMark.range(node.from, node.to));
            return;
          }
          case 'Superscript': {
            deco.push(superscriptMark.range(node.from, node.to));
            return;
          }
          case 'Emoji': {
            if (!touches(node.from, node.to)) {
              const glyph = emojiFor(state.sliceDoc(node.from + 1, node.to - 1));
              if (glyph !== null) {
                replaceWith(
                  node.from,
                  node.to,
                  Decoration.replace({ widget: new EmojiWidget(glyph) }),
                );
              }
            }
            return false;
          }
          case 'FootnoteRef': {
            if (!touches(node.from, node.to)) {
              const number = fnNumbers.get(state.sliceDoc(node.from + 2, node.to - 1));
              if (number !== undefined) {
                replaceWith(
                  node.from,
                  node.to,
                  Decoration.replace({ widget: new FootnoteRefWidget(number) }),
                );
              }
            }
            return false;
          }
          case 'FootnoteDef': {
            const first = doc.lineAt(node.from);
            const last = doc.lineAt(node.to);
            for (let pos = node.from; pos <= node.to;) {
              const line = doc.lineAt(pos);
              deco.push(
                (line.number === first.number ? footnoteDefLineFirst : footnoteDefLine).range(
                  line.from,
                ),
              );
              pos = line.to + 1;
            }
            if (!touches(node.from, node.to)) {
              const label = /^\s*\[\^([^\]]+)\]:/.exec(state.sliceDoc(node.from, first.to));
              const number = label === null ? undefined : fnNumbers.get(label[1]);
              if (label !== null && number !== undefined) {
                replaceWith(
                  node.from,
                  node.from + label[0].length,
                  Decoration.replace({ widget: new FootnoteDefMarkWidget(number) }),
                );
              }
            }
            return false;
          }
          case 'InlineCode': {
            if (node.from >= fmEnd) {
              deco.push(inlineCodeMark.range(node.from, node.to));
            }
            return;
          }
          case 'CodeMark': {
            // Only inline backticks -- fence marks are handled per block below.
            const parent = node.node.parent;
            if (parent?.name === 'InlineCode' && !touches(parent.from, parent.to)) {
              hide(node.from, node.to);
            }
            return;
          }
          case 'LinkMark': {
            // `[`, `]`, `(`, `)` of a link, or the `<`/`>` of an autolink.
            const parent = node.node.parent;
            if (
              parent &&
              (parent.name === 'Link' || parent.name === 'Autolink') &&
              !touches(parent.from, parent.to) &&
              !inWiki(node.from)
            ) {
              hide(node.from, node.to);
            }
            return;
          }
          case 'URL':
          case 'LinkTitle': {
            // Hide the target, keep the label. Only inside `Link` -- an
            // autolink's URL *is* the label, and an Image is replaced whole
            // by the block-render layer. A URL that IS the label (e.g.
            // `[https://example.com](https://example.com)`, what the
            // paste-link flow inserts) parses as a `URL` with parent
            // `Link` too, so only the target part (behind the `](`) may be
            // hidden -- otherwise the whole link renders empty.
            const parent = node.node.parent;
            if (
              parent?.name === 'Link' &&
              !touches(parent.from, parent.to) &&
              !inWiki(node.from) &&
              isLinkTarget(node.node, parent)
            ) {
              hide(node.from, node.to);
            }
            return;
          }
          case 'Blockquote': {
            // A callout (GitHub alert / Obsidian callout): the quote's
            // first line opens with `[!TYPE]`. The lines take the callout
            // container styling; the marker itself is replaced by the
            // icon (+ label, when no custom title follows).
            const first = doc.lineAt(node.from);
            const last = doc.lineAt(node.to);
            const lead = /^\s*>\s?/.exec(first.text)?.[0].length ?? 0;
            const marker = parseCalloutMarker(first.text.slice(lead));
            if (marker !== null) {
              // A foldable callout (req-54): `-` starts folded, `+` open,
              // the reader's flips invert that. The caret inside unfolds
              // it, like any construct reveals around the selection.
              const flipped = folds.has(first.from);
              const open =
                marker.fold === null ? null : (marker.fold === '+') !== flipped || touches(first.to + 1, node.to);
              const folded = open === false && last.number > first.number;
              const family = marker.info.family;
              for (let pos = Math.max(node.from, fmEnd); pos <= node.to;) {
                const line = doc.lineAt(pos);
                const isFirst = line.number === first.number;
                deco.push(
                  calloutLine(family, {
                    first: isFirst,
                    bodyFirst: !folded && line.number === first.number + 1,
                    last: line.number === last.number || (folded && isFirst),
                  }).range(line.from),
                );
                if (folded && !isFirst) {
                  deco.push(foldedLine.range(line.from));
                }
                pos = line.to + 1;
              }
              const titleRevealed = touches(first.from, first.to);
              const titleFrom = eatSpace(first.from + lead + marker.length);
              if (!titleRevealed && marker.title !== null && titleFrom < first.to && titleFrom >= fmEnd) {
                // The custom title takes the title's colour and weight;
                // in the reading view it folds on a click too.
                deco.push(
                  (open !== null && !reveal ? foldableTitleTextMark : titleTextMark).range(titleFrom, first.to),
                );
              }
              if (!titleRevealed) {
                const markerFrom = first.from + lead;
                const fold = open === null ? null : open ? 'open' : 'closed';
                replaceWith(
                  markerFrom,
                  eatSpace(markerFrom + marker.length),
                  Decoration.replace({
                    widget: new CalloutTitleWidget(family, marker.title === null ? marker.info.label : null, fold),
                  }),
                );
                if (fold !== null && first.to >= fmEnd) {
                  deco.push(Decoration.widget({ widget: new CalloutChevronWidget(fold), side: 1 }).range(first.to));
                }
              }
              return;
            }
            for (let pos = Math.max(node.from, fmEnd); pos <= node.to;) {
              const line = doc.lineAt(pos);
              deco.push(quoteLine.range(line.from));
              pos = line.to + 1;
            }
            return;
          }
          case 'QuoteMark': {
            if (!touchesLine(node.from)) {
              hide(node.from, eatSpace(node.to));
            }
            return;
          }
          case 'ListMark': {
            const ordered = node.node.parent?.parent?.name === 'OrderedList';
            // req-474: an item, a bullet or a number, hangs in one column per level, so its text
            // starts at one straight edge and wrapped lines run under the text, not
            // under the marker. Only where the marker is preceded by indentation
            // alone (an item inside a quote keeps the quote's own layout).
            const line = doc.lineAt(node.from);
            const lead = state.sliceDoc(line.from, node.from);
            if (node.from < fmEnd || !/^[ \t]*$/.test(lead)) {
              if (!ordered && !touchesLine(node.from)) {
                replaceWith(node.from, node.to, Decoration.replace({ widget: new BulletWidget() }));
              }
              return;
            }
            const depth = listDepth(node.node);
            const digits = listDigits(node.node, state);
            const markEnd = eatSpace(node.to);
            if (touchesLine(node.from)) {
              // The raw `- ` (and its indentation) takes the column it replaces, so the
              // text does not move when the caret comes onto the line.
              deco.push(listLine(depth, true, digits).range(line.from));
              if (markEnd > line.from) {
                deco.push(listSourceMark(depth).range(line.from, markEnd));
              }
              return;
            }
            deco.push(listLine(depth, false, digits).range(line.from));
            if (node.node.nextSibling?.name === 'Task') {
              hide(line.from, markEnd); // the checkbox takes the column
            } else {
              const widget = ordered ? new NumberWidget(state.sliceDoc(node.from, node.to)) : new BulletWidget(depth);
              replaceWith(line.from, markEnd, Decoration.replace({ widget }));
            }
            return;
          }
          case 'Task': {
            // Strike the text of a checked `- [x]` item -- kept even while
            // the line is being edited, since it is a readability cue, not
            // a syntax marker to reveal.
            const marker = node.node.getChild('TaskMarker');
            if (marker && /x/i.test(state.sliceDoc(marker.from, marker.to))) {
              const from = eatSpace(marker.to);
              if (node.to > from) {
                deco.push(taskDoneMark.range(from, node.to));
              }
            }
            return;
          }
          case 'TaskMarker': {
            if (touchesLine(node.from)) {
              return;
            }
            const checked = /x/i.test(state.sliceDoc(node.from, node.to));
            replaceWith(
              node.from,
              eatSpace(node.to),
              Decoration.replace({ widget: new CheckboxWidget(checked) }),
            );
            return;
          }
          case 'HorizontalRule': {
            if (!touchesLine(node.from)) {
              replaceWith(node.from, node.to, Decoration.replace({ widget: new HrWidget() }));
            }
            return;
          }
          case 'FencedCode': {
            if (node.from < fmEnd) {
              return false;
            }
            const firstLine = doc.lineAt(node.from);
            const lastLine = doc.lineAt(node.to);
            const revealed = touches(node.from, node.to);
            const info = node.node.getChild('CodeInfo');
            // A concealed ```mermaid or ```map fence is owned whole by block-render.ts
            // (the rendered widget). Adding line backgrounds / hiding
            // its fence lines here would fight that block replacement.
            const drawn = info ? fenceLang(state.sliceDoc(info.from, info.to)) : '';
            if (!revealed && (drawn === 'mermaid' || (drawn === MAP_FENCE && opts.drawsMaps === true))) {
              return false;
            }
            // The language badge shows only while the fence is concealed --
            // the raw ```lang already says it otherwise.
            const lang = !revealed && info ? state.sliceDoc(info.from, info.to).trim() : '';
            for (let pos = node.from; pos <= node.to;) {
              const line = doc.lineAt(pos);
              const cls =
                line.number === firstLine.number
                  ? lang
                    ? codeLineFirstWithLang(lang)
                    : codeLineFirst
                  : line.number === lastLine.number && CLOSING_FENCE.test(lastLine.text)
                    ? codeLineLast
                    : codeLine;
              deco.push(cls.range(line.from));
              pos = line.to + 1;
            }
            if (!revealed) {
              // The concealed fence lines stay as slim padding strips of the
              // block (they keep the `lp-code` background).
              hide(firstLine.from, firstLine.to);
              if (lastLine.number !== firstLine.number && CLOSING_FENCE.test(lastLine.text)) {
                hide(lastLine.from, lastLine.to);
              }
            }
            return false; // don't walk the embedded language's tree
          }
          default:
            return;
        }
      },
    });
  }

  // The wikilink bracket hiding itself (Live-Preview-only: the link styling
  // and Ctrl+click live in the language compartment's `wikilinks` plugin).
  // Revealed like inline formatting -- the selection touching the span
  // brings the raw syntax back. An alias hides everything left of it, so
  // only the alias text shows.
  const inCode = (pos: number): boolean => {
    let node: SyntaxNode | null = tree.resolveInner(pos, 1);
    for (; node !== null; node = node.parent) {
      if (/Code|Comment/.test(node.name)) {
        return true;
      }
    }
    return false;
  };
  for (const { start, end, occ } of wikiSpans) {
    if (touches(start, end) || inCode(start)) {
      continue;
    }
    if (occ.alias !== null) {
      hide(start, start + occ.aliasStart); // `[[`, target, `#anchor` and the `|`
    } else {
      hide(start, start + 2); // `[[`
    }
    hide(end - 2, end); // `]]`
  }

  return Decoration.set(deco, true);
}

/**
 * True when `node` is part of the Link's TARGET (the `(url "title")` behind
 * the label), not its label: the label ends at the second `]` LinkMark.
 */
function isLinkTarget(node: SyntaxNode, link: SyntaxNode): boolean {
  const marks = link.getChildren('LinkMark');
  const labelEnd = marks.length >= 2 ? marks[1].to : link.from;
  return node.from >= labelEnd;
}

/** Flip `[ ]` ⇄ `[x]` at `pos` (the marker start a checkbox widget replaced). */
function toggleTask(view: EditorView, pos: number): boolean {
  const match = /^\[([ xX])\]/.exec(view.state.sliceDoc(pos, pos + 3));
  if (!match) {
    return false;
  }
  view.dispatch({
    changes: { from: pos + 1, to: pos + 2, insert: match[1] === ' ' ? 'x' : ' ' },
    // Distinct from the Mod+Enter command's `input.toggleTask`: a CLICK on
    // the rendered checkbox is the same explicit "done" gesture as the
    // Tasks panel's row toggle, and the surface saves on it (the panel
    // always saved; a click that only dirtied the buffer never reached the
    // vault-scope task list).
    userEvent: 'input.toggleTask.click',
  });
  return true;
}

/** A click on a foldable callout's title widget flips it — no caret move, so the marker stays concealed. */
function toggleFoldAt(event: MouseEvent, view: EditorView): boolean {
  const target = event.target as HTMLElement | null;
  const title = target?.closest('.lp-callout-foldable');
  if (!title) {
    return false;
  }
  event.preventDefault();
  view.dispatch({ effects: toggleCalloutFold.of(view.state.doc.lineAt(view.posAtDOM(title)).from) });
  return true;
}

export const livePreviewConceal = (opts: ConcealOptions = {}) => [
  calloutFolds,
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;

      constructor(view: EditorView) {
        this.decorations = concealDecorations(view.state, view.visibleRanges, opts);
      }

      update(update: ViewUpdate): void {
        // The tree-identity check catches the async parser finishing after the
        // doc/selection/viewport last changed -- without it, constructs beyond
        // the initial parse budget would stay raw until the next interaction.
        if (
          update.docChanged ||
          update.selectionSet ||
          update.viewportChanged ||
          update.transactions.some(focusChanged) ||
          update.state.field(calloutFolds) !== update.startState.field(calloutFolds) ||
          syntaxTree(update.state) !== syntaxTree(update.startState)
        ) {
          this.decorations = concealDecorations(update.state, update.view.visibleRanges, opts);
        }
      }
    },
    {
      decorations: (v) => v.decorations,
      eventHandlers: {
        mousedown(event, view) {
          // Folding changes the view, not the document: read-only too.
          if (toggleFoldAt(event, view)) {
            return true;
          }
          // Toggling a task checkbox edits the document -- never in a
          // read-only state (the dispatch itself would bypass `readOnly`).
          if (view.state.readOnly) {
            return false;
          }
          const target = event.target as HTMLElement | null;
          const wrap = target?.closest?.('.lp-task') ?? null;
          return wrap ? toggleTask(view, view.posAtDOM(wrap)) : false;
        },
      },
    },
  ),
];
