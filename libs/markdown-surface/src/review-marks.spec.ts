// @vitest-environment jsdom
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { reviewMarks, reviewMarksField, ReviewMarksConfig, setActiveReviewMark, setHoveredReviewMark, setReviewMarks, setReviewMarkup } from './review-marks';

const TEXT = 'Mouse or arrow keys move the basket; space collects the nut.';

let view: EditorView | null = null;

function make(overrides: Partial<ReviewMarksConfig> = {}): { view: EditorView; config: ReviewMarksConfig } {
  const config: ReviewMarksConfig = {
    onActivate: vi.fn(),
    onMapped: vi.fn(),
    attach: vi.fn(() => () => undefined),
    ...overrides,
  };
  view = new EditorView({ state: EditorState.create({ doc: TEXT, extensions: reviewMarks(config) }), parent: document.body });
  return { view, config };
}

afterEach(() => {
  view?.destroy();
  view = null;
});

describe('reviewMarks', () => {
  const from = TEXT.indexOf('space');

  it('draws a mark per comment, the active one stronger, and tells the host it attached', () => {
    const { view, config } = make();
    expect(config.attach).toHaveBeenCalledWith(view);
    view.dispatch({ effects: [setReviewMarks.of([{ id: 'c1', from, to: from + 22, kind: 'comment' }]), setActiveReviewMark.of('c1')] });
    const mark = view.contentDOM.querySelector('.cm-review-mark');
    expect(mark?.textContent).toBe('space collects the nut');
    expect(mark?.classList.contains('cm-review-active')).toBe(true);
  });

  it('moves the marks with an edit and reports them', () => {
    const { view, config } = make();
    view.dispatch({ effects: setReviewMarks.of([{ id: 'c1', from, to: from + 22, kind: 'comment' }]) });
    view.dispatch({ changes: { from: 0, insert: 'Note: ' } });
    expect(view.state.field(reviewMarksField).marks[0]).toMatchObject({ from: from + 6, to: from + 28 });
    const [shown, marks, changes] = vi.mocked(config.onMapped).mock.calls.at(-1)!;
    expect(shown).toBe(view);
    expect(marks).toEqual([expect.objectContaining({ id: 'c1', from: from + 6 })]);
    // The edit itself, for positions the host holds outside the marks.
    expect(changes.mapPos(from)).toBe(from + 6);
  });

  it('leaves out a mark past the end, so the next edit goes through', () => {
    const { view } = make();
    view.dispatch({ effects: setReviewMarks.of([{ id: 'c1', from: 500, to: 510, kind: 'comment' }, { id: 'c2', from, to: from + 5, kind: 'comment' }]) });
    expect(view.state.field(reviewMarksField).marks.map((mark) => mark.id)).toEqual(['c2']);
    view.dispatch({ changes: { from: 0, insert: 'x' } });
    expect(view.state.doc.toString()).toBe(`x${TEXT}`);
  });

  it('draws a suggestion as the struck passage plus the new text in All markup', () => {
    const { view } = make();
    view.dispatch({ effects: [setReviewMarks.of([{ id: 's1', from, to: from + 5, kind: 'suggestion', proposed: 'click' }]), setReviewMarkup.of('all')] });
    expect(view.contentDOM.querySelector('.cm-review-delete')?.textContent).toBe('space');
    expect(view.contentDOM.querySelector('.cm-review-insert')?.textContent).toBe('click');
  });

  describe('how the text shows them (req-831, board E)', () => {
    const change = { id: 's1', from, to: from + 5, kind: 'suggestion', proposed: 'click', tracked: true } as const;

    it('Simple markup is the default: the text reads as it would be with the change accepted', () => {
      const { view } = make();
      view.dispatch({ effects: setReviewMarks.of([change]) });
      expect(view.state.field(reviewMarksField).markup).toBe('simple');
      expect(view.contentDOM.querySelector('.cm-review-delete')).toBeNull();
      expect(view.contentDOM.querySelector('.cm-review-insert')).toBeNull();
      expect(view.contentDOM.querySelector('.cm-review-accepted')?.textContent).toBe('click');
      expect(view.contentDOM.textContent).toBe(TEXT.replace('space', 'click'));
    });

    it('Simple markup marks a change while its card is the active one: the old words struck, the new underlined', () => {
      const { view } = make();
      view.dispatch({ effects: [setReviewMarks.of([change]), setActiveReviewMark.of('s1')] });
      expect(view.contentDOM.querySelector('.cm-review-delete.cm-review-active')?.textContent).toBe('space');
      expect(view.contentDOM.querySelector('.cm-review-insert.cm-review-active')?.textContent).toBe('click');
      view.dispatch({ effects: setActiveReviewMark.of(null) });
      expect(view.contentDOM.querySelector('.cm-review-accepted')?.textContent).toBe('click');
    });

    it('the pointer on a card frames the new words and leaves the text as long as it was', () => {
      const { view } = make();
      const comment = { id: 'c1', from: 0, to: 5, kind: 'comment' } as const;
      const note = { id: 'ins', from: TEXT.length, to: TEXT.length, kind: 'suggestion', proposed: ' Go.', insert: true, tracked: true } as const;
      view.dispatch({ effects: setReviewMarks.of([comment, change, note]) });
      const before = view.contentDOM.textContent;
      for (const id of ['s1', 'ins']) {
        view.dispatch({ effects: setHoveredReviewMark.of(id) });
        expect(view.contentDOM.textContent).toBe(before);
        expect(view.contentDOM.querySelector('.cm-review-delete')).toBeNull();
        expect(view.contentDOM.querySelector('.cm-review-accepted.cm-review-hovered')?.getAttribute('data-review-id')).toBe(id);
      }
      view.dispatch({ effects: setHoveredReviewMark.of('c1') });
      expect(view.contentDOM.querySelector('.cm-review-mark.cm-review-active')?.textContent).toBe('Mouse');
      view.dispatch({ effects: setHoveredReviewMark.of(null) });
      expect(view.contentDOM.querySelector('.cm-review-hovered, .cm-review-active')).toBeNull();
    });

    it('Simple markup: an insertion is plain text and a deletion is gone', () => {
      const { view } = make();
      view.dispatch({
        effects: setReviewMarks.of([
          { id: 'ins', from: 0, to: 0, kind: 'suggestion', proposed: 'Note: ', insert: true, tracked: true },
          { id: 'del', from: TEXT.indexOf('the nut'), to: TEXT.length, kind: 'suggestion', proposed: '', tracked: true },
        ]),
      });
      expect(view.contentDOM.textContent).toBe('Note: Mouse or arrow keys move the basket; space collects ');
      expect(view.contentDOM.querySelector('.cm-review-insert.cm-review-accepted')?.textContent).toBe('Note: ');
    });

    it('a passage shown as accepted goes as a whole: it is atomic, so Backspace at its edge never eats a hidden character', () => {
      const { view } = make();
      const atomic = (): string[] =>
      view.state.facet(EditorView.atomicRanges).flatMap((hook) => {
        const out: string[] = [];
        for (let it = hook(view).iter(); it.value !== null; it.next()) {
          out.push(`${it.from}-${it.to}`);
        }
        return out;
      });
      view.dispatch({ effects: [setReviewMarks.of([change]), setReviewMarkup.of('all')] });
      expect(atomic()).toEqual([]);
      view.dispatch({ effects: setReviewMarkup.of('simple') });
      expect(atomic()).toEqual([`${from}-${from + 5}`]);
      view.dispatch({ effects: setActiveReviewMark.of('s1') });
      expect(atomic()).toEqual([]);
    });

    it('All markup is the drawing of req-654, Hidden shows nothing and the note keeps its own text', () => {
      const { view } = make();
      view.dispatch({ effects: setReviewMarks.of([change]) });
      view.dispatch({ effects: setReviewMarkup.of('all') });
      expect(view.contentDOM.querySelector('.cm-review-delete.cm-review-tracked')).not.toBeNull();
      expect(view.contentDOM.querySelector('.cm-review-insert.cm-review-tracked')).not.toBeNull();
      view.dispatch({ effects: setReviewMarkup.of('hidden') });
      expect(view.contentDOM.querySelectorAll('[data-review-id]')).toHaveLength(0);
      expect(view.contentDOM.textContent).toBe(TEXT);
    });

    it('a comment is a hairline in Simple markup, filled in All markup, filled strong while its card is active', () => {
      const { view } = make();
      view.dispatch({ effects: setReviewMarks.of([{ id: 'c1', from, to: from + 22, kind: 'comment' }]) });
      expect(view.contentDOM.querySelector('.cm-review-mark.cm-review-simple')).not.toBeNull();
      view.dispatch({ effects: setReviewMarkup.of('all') });
      expect(view.contentDOM.querySelector('.cm-review-mark')?.classList.contains('cm-review-simple')).toBe(false);
      view.dispatch({ effects: [setReviewMarkup.of('simple'), setActiveReviewMark.of('c1')] });
      expect(view.contentDOM.querySelector('.cm-review-mark.cm-review-simple.cm-review-active')).not.toBeNull();
    });

    it('a settled thread draws nothing', () => {
      const { view } = make();
      view.dispatch({ effects: setReviewMarks.of([{ ...change, settled: true }, { id: 'c1', from, to: from + 22, kind: 'comment', settled: true }]) });
      expect(view.contentDOM.querySelectorAll('[data-review-id]')).toHaveLength(0);
    });

    it('a click on the new text Simple markup shows activates the change', () => {
      const { view, config } = make();
      view.dispatch({ effects: setReviewMarks.of([change]) });
      view.contentDOM.querySelector('.cm-review-accepted')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      expect(config.onActivate).toHaveBeenCalledWith('s1');
    });
  });

  it('floats nothing over a selection (req-440: Comment is a context-menu row)', () => {
    const { view } = make();
    view.dispatch({ selection: { anchor: from, head: from + 5 } });
    expect(document.querySelector('.cm-tooltip')).toBeNull();
  });
});
