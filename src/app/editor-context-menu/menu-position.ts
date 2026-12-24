import { syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { cellOffset } from '@markdown-surface/table-edit';

/**
 * Where in the document a right-click landed (req-468): the text position
 * under the pointer, or -- on a table Live Preview renders as a widget --
 * the source cell the clicked `<td>` / `<th>` stands for (the widget's
 * header row is the source's first line, its body rows follow the
 * delimiter row). `null` when neither maps.
 */
export function clickedTextPos(view: EditorView, target: Element, point: { x: number; y: number } | null): number | null {
  const cell = target.closest('td, th');
  const table = cell?.closest('table') ?? null;
  if (cell instanceof HTMLTableCellElement && table !== null && view.contentDOM.contains(table)) {
    try {
      const rows = [...table.querySelectorAll('tr')];
      const index = rows.indexOf(cell.parentElement as HTMLTableRowElement);
      const first = view.state.doc.lineAt(tableStart(view.state, view.posAtDOM(table)));
      const lineNo = first.number + (index <= 0 ? 0 : index + 1);
      if (index >= 0 && lineNo <= view.state.doc.lines) {
        const line = view.state.doc.line(lineNo);
        return line.from + cellOffset(line.text, cell.cellIndex);
      }
    } catch {
      // `posAtDOM` rejects a node outside the document: fall through to the pointer
    }
  }
  let domPos: number | null;
  try {
    domPos = view.posAtDOM(target);
  } catch {
    domPos = null;
  }
  let coordsPos: number | null = null;
  if (point !== null) {
    try {
      coordsPos = view.posAtCoords(point);
    } catch {
      coordsPos = null; // no layout to ask (a detached view)
    }
  }
  // The pointer is the finer answer, as long as it agrees with the clicked node about the line.
  if (coordsPos !== null && (domPos === null || view.state.doc.lineAt(domPos).number === view.state.doc.lineAt(coordsPos).number)) {
    return coordsPos;
  }
  return domPos;
}

/**
 * Where the `Table` node around `pos` starts: the rendered widget's DOM maps
 * to one edge of its range (start or end, depending on how the widget sits),
 * the tree knows the table's first line either way.
 */
function tableStart(state: EditorState, pos: number): number {
  const tree = syntaxTree(state);
  for (const at of [pos, Math.max(0, pos - 1)]) {
    for (const side of [1, -1] as const) {
      for (let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(at, side); node !== null; node = node.parent) {
        if (node.name === 'Table') {
          return node.from;
        }
      }
    }
  }
  return pos;
}
