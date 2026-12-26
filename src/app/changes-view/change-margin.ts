/**
 * The bars in the left margin beside what a request changed: one per passage, in a table one per row. They lie in a
 * layer of their own, so they move no text; between two counts they follow his typing.
 */
import { StateEffect, StateField, type Extension } from '@codemirror/state';
import { EditorView, RectangleMarker, layer } from '@codemirror/view';
import { renderedRows, tableFromOf } from '@markdown-surface/live-preview/table-cell-dom';

/** A stretch of the text that changed; a point where something was removed. */
export interface ChangedSpan {
  readonly from: number;
  readonly to: number;
}

interface Box {
  readonly top: number;
  readonly bottom: number;
}

/** How far left of the text a bar stands, its width, and the air to the lines of its table row. */
const DISTANCE = 19;
const WIDTH = 3;
const ROW_AIR = 3;
/** The height of the mark where something was removed between two lines. */
const POINT_HEIGHT = 6;

export const setChangedSpans = StateEffect.define<readonly ChangedSpan[]>();

const changedSpans = StateField.define<readonly ChangedSpan[]>({
  create: () => [],
  update(spans, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setChangedSpans)) {
        const end = tr.newDoc.length;
        return effect.value.map(({ from, to }) => ({ from: Math.min(from, end), to: Math.min(to, end) }));
      }
    }
    return tr.docChanged ? spans.map(({ from, to }) => ({ from: tr.changes.mapPos(from, -1), to: tr.changes.mapPos(to, 1) })) : spans;
  },
});

/** The table rows drawn now, by the start of their line in the text. */
function drawnRows(view: EditorView): ReadonlyMap<number, HTMLTableRowElement> {
  const rows = new Map<number, HTMLTableRowElement>();
  for (const widget of view.contentDOM.querySelectorAll<HTMLElement>('.lp-table')) {
    const from = tableFromOf(view, widget);
    if (from === null) {
      continue;
    }
    const head = view.state.doc.lineAt(from).number;
    renderedRows(widget).forEach((row, i) => {
      // The line under the header is drawn as a rule, not as a row.
      const line = head + (i === 0 ? 0 : i + 1);
      if (line <= view.state.doc.lines) {
        rows.set(view.state.doc.line(line).from, row);
      }
    });
  }
  return rows;
}

/** Where a changed stretch stands on the screen: its table rows, or the lines of its text. */
function boxesOf(view: EditorView, span: ChangedSpan, rows: ReadonlyMap<number, HTMLTableRowElement>): Box[] {
  const boxes: Box[] = [];
  const doc = view.state.doc;
  let text: { from: number; to: number } | null = null;
  const closeText = (): void => {
    const [top, bottom] = text === null ? [null, null] : [view.coordsAtPos(text.from, 1), view.coordsAtPos(text.to, -1)];
    if (top !== null && bottom !== null) {
      boxes.push(text!.from === text!.to && span.from === span.to ? { top: top.top, bottom: top.top + POINT_HEIGHT } : { top: top.top, bottom: bottom.bottom });
    }
    text = null;
  };
  for (let line = doc.lineAt(span.from); ; line = doc.line(line.number + 1)) {
    const row = rows.get(line.from);
    if (row !== undefined) {
      closeText();
      const rect = row.getBoundingClientRect();
      boxes.push({ top: rect.top + ROW_AIR, bottom: rect.bottom - ROW_AIR });
    } else {
      text = { from: text === null ? Math.max(line.from, span.from) : text.from, to: Math.min(line.to, span.to) };
    }
    if (line.to >= span.to || line.number === doc.lines) {
      closeText();
      return boxes;
    }
  }
}

function bars(view: EditorView): RectangleMarker[] {
  const { from: top, to: bottom } = view.viewport;
  const spans = view.state.field(changedSpans).filter((span) => span.to >= top && span.from <= bottom);
  if (spans.length === 0) {
    return [];
  }
  const scroller = view.scrollDOM.getBoundingClientRect();
  const [x, y] = [scroller.left - view.scrollDOM.scrollLeft, scroller.top - view.scrollDOM.scrollTop];
  const column = view.contentDOM.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(view.contentDOM).paddingLeft || '0');
  const rows = drawnRows(view);
  const seen = new Map<number, Box>();
  for (const span of spans) {
    for (const box of boxesOf(view, { from: Math.max(span.from, top), to: Math.min(span.to, bottom) }, rows)) {
      seen.set(Math.round(box.top), box);
    }
  }
  return [...seen.values()].map((box) => new RectangleMarker('cm-change-bar', column - DISTANCE - x, box.top - y, WIDTH, Math.max(POINT_HEIGHT, box.bottom - box.top)));
}

export function changeMargin(): Extension {
  return [
    changedSpans,
    layer({
      above: true,
      class: 'cm-change-margin',
      update: () => true,
      markers: bars,
    }),
    EditorView.baseTheme({
      '.cm-change-margin': { pointerEvents: 'none' },
      '.cm-change-bar': { background: 'var(--review-ink, var(--text-4))', borderRadius: 'var(--radius-chip)' },
    }),
  ];
}
