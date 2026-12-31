import type { ChangeSpec, Line, Text, Transaction, TransactionSpec } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { CodeMirrorModules } from '../../../shared/plugin-api/renderer';
import { dateTickedLine, LIST_MARKER } from '../shared/task-line.js';

/** 1 = up to the text or the box, 2 = what is in the box. */
const LIST_ITEM = new RegExp(String.raw`^(\s*${LIST_MARKER}\s+)(?:\[([ xX])\]\s)?`);

/** Ctrl+Enter, and the completion date that goes with every box the editor ticks. `run` does the same for the menu. */
export function taskToggle(cm: CodeMirrorModules): { readonly extension: unknown; run(): void } {
  const { EditorView: View, keymap } = cm.view;
  /** The menu takes the focus away, so the editor that had it last is meant. */
  let focused: EditorView | null = null;
  return {
    extension: [
      View.domEventHandlers({ focus: (_event, view) => void (focused = view) }),
      keymap.of([{ key: 'Mod-Enter', run: toggleTasks }]),
      cm.state.EditorState.transactionFilter.of(withDates),
    ],
    run: () => focused !== null && toggleTasks(focused),
  };
}

/** Every line the ranges touch, once. */
function linesOf(doc: Text, ranges: readonly { readonly from: number; readonly to: number }[]): Line[] {
  const numbers = new Set<number>();
  for (const { from, to } of ranges) {
    for (let at = doc.lineAt(from).number; at <= doc.lineAt(to).number; at++) {
      numbers.add(at);
    }
  }
  return [...numbers].map((at) => doc.line(at));
}

/** Ticks or clears the boxes of the selected lines; a line without one gets one. */
function toggleTasks(view: EditorView): boolean {
  const { state } = view;
  const changes = state.readOnly ? [] : linesOf(state.doc, state.selection.ranges).flatMap(toggled);
  if (changes.length === 0) {
    return false;
  }
  view.dispatch({ changes, scrollIntoView: true, userEvent: 'input.toggleTask' });
  return true;
}

function toggled({ from, text }: Line): ChangeSpec[] {
  const [, start, box] = LIST_ITEM.exec(text) ?? [];
  if (start === undefined) {
    return text.trim() === '' ? [] : [{ from, insert: '- [ ] ' }];
  }
  const at = from + start.length;
  return [
    box === undefined ? { from: at, insert: '[ ] ' } : { from: at + 1, to: at + 2, insert: box === ' ' ? 'x' : ' ' },
  ];
}

/** Adds the date to the step that ticked a box, or takes it off: here, or at a click on a box in Live Preview. */
function withDates(tr: Transaction): TransactionSpec | readonly TransactionSpec[] {
  if (!tr.docChanged || !tr.isUserEvent('input.toggleTask')) {
    return tr;
  }
  const touched: { from: number; to: number }[] = [];
  tr.changes.iterChangedRanges((_fromA, _toA, from, to) => touched.push({ from, to }));
  const changes = linesOf(tr.newDoc, touched).flatMap((line) => difference(line, dateTickedLine(line.text)));
  return changes.length === 0 ? tr : [tr, { changes, sequential: true }];
}

/** Only what differs is written, so the caret keeps its place on the line. */
function difference({ from, to, text }: Line, next: string): ChangeSpec[] {
  if (next === text) {
    return [];
  }
  const shorter = Math.min(text.length, next.length);
  let start = 0;
  while (start < shorter && text[start] === next[start]) {
    start++;
  }
  let end = 0;
  while (end < shorter - start && text.at(-1 - end) === next.at(-1 - end)) {
    end++;
  }
  return [{ from: from + start, to: to - end, insert: next.slice(start, next.length - end) }];
}
