import { EditorView } from '@codemirror/view';
import { renderedRows, tableFromOf } from '@markdown-surface/live-preview/table-cell-dom';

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

/** Brings a place to the middle of the window, in a long table its row. */
export function scrollToSpan(view: EditorView, span: { readonly from: number }): void {
  view.dispatch({ effects: EditorView.scrollIntoView(span.from, { y: 'center' }) });
  view.requestMeasure({
    key: scrollToSpan,
    read: () => drawnRows(view).get(view.state.doc.lineAt(span.from).from),
    write: (row) => row?.scrollIntoView({ block: 'center' }),
  });
}
