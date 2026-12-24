// @vitest-environment jsdom
import { history, undo } from '@codemirror/commands';
import { Compartment, EditorState, StateEffect, StateField, type Extension } from '@codemirror/state';
import { Decoration, EditorView } from '@codemirror/view';
import { updateOrRescue } from './rescued-update';

const place = StateEffect.define<number>();

/** An extension that keeps a position and maps it with every edit: one from another text makes the next edit throw. */
const mapped = StateField.define<number | null>({
  create: () => null,
  update(value, tr) {
    const at = value === null ? null : tr.changes.mapPos(value);
    return tr.effects.reduce<number | null>((now, effect) => (effect.is(place) ? effect.value : now), at);
  },
});

/** The same in decorations: here the state takes the edit and the drawing throws. */
const drawn = StateField.define<number | null>({
  create: () => null,
  update: (value, tr) => tr.effects.reduce<number | null>((now, effect) => (effect.is(place) ? effect.value : now), value),
  provide: (field) =>
    EditorView.decorations.from(field, (at) => (at === null ? Decoration.none : Decoration.set(Decoration.mark({ class: 'x' }).range(at, at + 2)))),
});

describe('updateOrRescue', () => {
  let view: EditorView | undefined;
  afterEach(() => view?.destroy());

  function mount(extensions: Extension): { view: EditorView; edited: string[]; failed: unknown[] } {
    const edited: string[] = [];
    const failed: unknown[] = [];
    const all = [
      extensions,
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          edited.push(update.state.doc.toString());
        }
      }),
    ];
    view = new EditorView({
      parent: document.body,
      state: EditorState.create({ extensions: all }),
      dispatchTransactions: (transactions, target) =>
        updateOrRescue(target, transactions, { extensions: () => all, edited: (text) => edited.push(text), failed: (error) => failed.push(error) }),
    });
    return { view, edited, failed };
  }

  const type = (target: EditorView, text: string): void => {
    for (const letter of text) {
      const at = target.state.doc.length;
      target.dispatch({ changes: { from: at, insert: letter }, selection: { anchor: at + 1 } });
    }
  };

  for (const [name, extension] of [['its memory', mapped], ['its drawing', drawn]] as const) {
    it(`keeps every letter when an extension throws over ${name}, and the owner hears of each`, () => {
      const { view, edited, failed } = mount(extension);
      view.dispatch({ effects: place.of(58) });
      type(view, 'Hallo');

      expect(view.state.doc.toString()).toBe('Hallo');
      expect(view.contentDOM.textContent).toBe('Hallo');
      expect(view.state.selection.main.head).toBe(5);
      expect(edited).toEqual(['H', 'Ha', 'Hal', 'Hall', 'Hallo']);
      expect(failed.length).toBeGreaterThan(0);
    });
  }

  it('changes nothing about an edit that goes through', () => {
    const { view, edited, failed } = mount(history());
    type(view, 'Ha');
    expect(edited).toEqual(['H', 'Ha']);
    expect(failed).toEqual([]);
    expect(undo(view)).toBe(true);
  });

  it('a lock that came in the failing step still holds', () => {
    const lock = new Compartment();
    const { view } = mount([mapped, lock.of([])]);
    view.dispatch({ effects: place.of(58) });
    view.dispatch({ changes: { from: 0, insert: 'H' }, effects: lock.reconfigure(EditorState.readOnly.of(true)) });
    expect(view.state.doc.toString()).toBe('H');
    expect(view.state.readOnly).toBe(true);
  });

  it('refuses a transaction built on another text', () => {
    const { view } = mount([]);
    type(view, 'Hallo');
    const foreign = EditorState.create({ doc: 'another' }).update({ changes: { from: 0, insert: 'x' } });
    expect(() => view.dispatch(foreign)).toThrow();
    expect(view.state.doc.toString()).toBe('Hallo');
  });
});
