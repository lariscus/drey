import { syntaxTree } from '@codemirror/language';
import type { EditorState, Extension, Range } from '@codemirror/state';
import { Decoration, ViewPlugin, type DecorationSet, type EditorView, type ViewUpdate } from '@codemirror/view';
import { frontmatterEnd } from '../markdown-frontmatter';

/**
 * The vertical rhythm of a document: a heading line carries its level
 * (`lp-head lp-head-2`), a blank line says whether it stands between two
 * blocks (`lp-gap`) or beside a heading, whose own spacing replaces it
 * (`lp-gap-head`); the one the caret stands in (a focused Live
 * Preview only) also says `lp-gap-caret`. The
 * heights are the theme's; only View sets the blank lines, because in Live
 * Preview the caret needs a whole row there.
 */
const headLines = [1, 2, 3, 4, 5, 6].map((level) => Decoration.line({ class: `lp-head lp-head-${level}` }));
const gapLine = Decoration.line({ class: 'lp-gap' });
const headGapLine = Decoration.line({ class: 'lp-gap-head' });
// The blank row the caret stands in is a text row's height, so the first letter typed into it moves nothing below it.
const caretGapLine = Decoration.line({ class: 'lp-gap lp-gap-caret' });
const caretHeadGapLine = Decoration.line({ class: 'lp-gap-head lp-gap-caret' });

const HEADING = /^(?:ATX|Setext)Heading([1-6])$/;
const VERBATIM = new Set(['FencedCode', 'CodeBlock', 'HTMLBlock', 'CommentBlock']);

/** The heading level of the line at `pos`: 0 for text, null inside a block whose blank lines are content. */
function levelAt(state: EditorState, pos: number): number | null {
  for (let at: ReturnType<ReturnType<typeof syntaxTree>['resolve']> | null = syntaxTree(state).resolve(pos, 1); at !== null; at = at.parent) {
    const level = HEADING.exec(at.name)?.[1];
    if (level !== undefined) {
      return Number(level);
    }
    if (VERBATIM.has(at.name)) {
      return null;
    }
  }
  return 0;
}

function besideHeading(state: EditorState, number: number): boolean {
  for (const step of [-1, 1]) {
    let next = number + step;
    while (next >= 1 && next <= state.doc.lines && state.doc.line(next).text.trim() === '') {
      next += step;
    }
    if (next >= 1 && next <= state.doc.lines && (levelAt(state, state.doc.line(next).from) ?? 0) > 0) {
      return true;
    }
  }
  return false;
}

function rhythmOf(view: EditorView): DecorationSet {
  const { state } = view;
  const ranges: Range<Decoration>[] = [];
  let last = state.doc.lineAt(frontmatterEnd(state.sliceDoc())).number - 1;
  // Only a focused Live Preview marks the caret's row: View and an editor nobody is in keep their DOM wherever the caret lands.
  const caretLines = new Set(
    view.hasFocus && !view.dom.classList.contains('cm-view') ? state.selection.ranges.map((range) => state.doc.lineAt(range.head).number) : [],
  );
  for (const { from, to } of view.visibleRanges) {
    for (let line = state.doc.lineAt(from); ; line = state.doc.line(line.number + 1)) {
      if (line.number > last) {
        last = line.number;
        const level = levelAt(state, line.from);
        if (level !== null && line.text.trim() === '') {
          const beside = besideHeading(state, line.number);
          const caret = caretLines.has(line.number);
          ranges.push((beside ? (caret ? caretHeadGapLine : headGapLine) : caret ? caretGapLine : gapLine).range(line.from));
        } else if (level !== null && level > 0) {
          ranges.push(headLines[level - 1]!.range(line.from));
        }
      }
      if (line.to >= to || line.number === state.doc.lines) {
        break;
      }
    }
  }
  return Decoration.set(ranges);
}

export const documentRhythm: Extension = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = rhythmOf(view);
    }

    update(update: ViewUpdate): void {
      if (update.docChanged || update.selectionSet || update.focusChanged || update.viewportChanged || syntaxTree(update.state) !== syntaxTree(update.startState)) {
        this.decorations = rhythmOf(update.view);
      }
    }
  },
  { decorations: (plugin) => plugin.decorations },
);
