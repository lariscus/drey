import { StateEffect, StateField, type Extension } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';

const reveal = StateEffect.define<number>();

const mark = Decoration.line({ class: 'cm-revealedLine' });

/** The line somebody was led to: marked until the caret moves or the text changes. */
const revealedLine = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update: (marks, transaction) => {
    const at = transaction.effects.find((effect) => effect.is(reveal));
    if (at !== undefined) {
      return Decoration.set([mark.range(at.value as number)]);
    }
    return transaction.docChanged || transaction.selection !== undefined ? Decoration.none : marks;
  },
  provide: (field) => EditorView.decorations.from(field),
});

// Two classes: the theme keeps the active line without a ground of its own.
const marking: Extension = [revealedLine, EditorView.theme({ '.cm-line.cm-revealedLine': { backgroundColor: 'var(--active-bg)' } })];

/** Puts the caret at `anchor`, the start of a line, marks the line and scrolls it into the upper third, so what follows it can be read. */
export function revealLine(view: EditorView, anchor: number): void {
  if (view.state.field(revealedLine, false) === undefined) {
    view.dispatch({ effects: StateEffect.appendConfig.of(marking) });
  }
  view.dispatch({ selection: { anchor }, effects: [reveal.of(anchor), EditorView.scrollIntoView(anchor, { y: 'start', yMargin: view.scrollDOM.clientHeight / 4 })] });
}
