// @vitest-environment jsdom
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { passageEnd, reviewInlineRoom } from './review-inline';
import { reviewLaneRoom } from './review-lane';
import { reviewMarks, setReviewMarks, setReviewMarkup, type ReviewMark } from './review-marks';

/**
 * The cards in the text (req-832; the concept of req-776 D1 and §6, board H): where the worked column has no room for
 * the lane, each thread's card stands under its passage — a block widget the host draws the card into — with one at
 * the top for the detached ones; the bars and the dots move to the left margin; nothing while the markup is hidden.
 */

const TEXT = '# Goal\n\nChestnut lends the hazelnut\nfor a limited time.\n\n## Keys\n\nA visit runs on a key.';
const MARKS: ReviewMark[] = [
  { id: 'c1', from: TEXT.indexOf('limited'), to: TEXT.indexOf('limited') + 7, kind: 'suggestion', proposed: 'ten-minute', tracked: true },
  { id: 'c1', from: TEXT.indexOf('key.'), to: TEXT.indexOf('key.') + 3, kind: 'suggestion', proposed: 'lease', tracked: true },
  { id: 'c2', from: TEXT.indexOf('A visit'), to: TEXT.indexOf('A visit') + 7, kind: 'comment' },
];

let view: EditorView | null = null;

/** The host's side: which card it was asked to draw where. */
function make(room: 'inline' | 'lane' | 'none' = 'inline'): { view: EditorView; mountCard: ReturnType<typeof vi.fn>; disposed: string[] } {
  const disposed: string[] = [];
  const mountCard = vi.fn((dom: HTMLElement, id: string | null) => {
    dom.textContent = `card ${id ?? 'top'}`;
    return () => disposed.push(id ?? 'top');
  });
  const compartment = new Compartment();
  const ext = room === 'inline' ? reviewInlineRoom.of(true) : room === 'lane' ? reviewLaneRoom.of(true) : [];
  view = new EditorView({
    state: EditorState.create({
      doc: TEXT,
      extensions: [
        reviewMarks({ onActivate: vi.fn(), onMapped: vi.fn(), attach: () => () => undefined, inline: { mountCard } }),
        compartment.of(ext),
      ],
    }),
    parent: document.body,
  });
  return { view, mountCard, disposed };
}

const flush = (): Promise<void> => new Promise((resolve) => queueMicrotask(resolve));
const cards = (v: EditorView): string[] => [...v.dom.querySelectorAll<HTMLElement>('.cm-review-inline')].map((el) => el.dataset['reviewCard'] ?? 'top');

afterEach(() => {
  view?.destroy();
  view = null;
});

describe('passageEnd — where a card stands under its passage', () => {
  const state = EditorState.create({ doc: TEXT });
  it('the last line of the paragraph the position is in', () => {
    expect(passageEnd(state, TEXT.indexOf('Chestnut'))).toBe(TEXT.indexOf('time.') + 5);
  });
  it('a heading is a passage of its own', () => {
    expect(passageEnd(state, 2)).toBe(TEXT.indexOf('\n'));
  });
  it('stops at a heading under the paragraph', () => {
    const s = EditorState.create({ doc: 'One\n## Two' });
    expect(passageEnd(s, 0)).toBe(3);
  });
  it('a list item is a passage of its own, with its continuation lines: the card stands before the next item', () => {
    const doc = '- first\n  goes on\n- second\n  - nested\n1. third';
    const s = EditorState.create({ doc });
    expect(passageEnd(s, 2)).toBe(doc.indexOf('goes on') + 7);
    expect(passageEnd(s, doc.indexOf('goes on'))).toBe(doc.indexOf('goes on') + 7);
    expect(passageEnd(s, doc.indexOf('second'))).toBe(doc.indexOf('second') + 6);
    expect(passageEnd(s, doc.indexOf('nested'))).toBe(doc.indexOf('nested') + 6);
    expect(passageEnd(s, doc.indexOf('third'))).toBe(doc.length);
  });
  it('a paragraph ends where a list starts', () => {
    const s = EditorState.create({ doc: 'Intro\n- item' });
    expect(passageEnd(s, 0)).toBe(5);
  });
  it('a table is one passage: the card stands under its last row, and a paragraph ends where a table starts', () => {
    const doc = 'Before\n| a | b |\n| - | - |\n| 1 | 2 |\nAfter';
    const s = EditorState.create({ doc });
    expect(passageEnd(s, doc.indexOf('| a'))).toBe(doc.indexOf('| 1 | 2 |') + 9);
    expect(passageEnd(s, doc.indexOf('| 1'))).toBe(doc.indexOf('| 1 | 2 |') + 9);
    expect(passageEnd(s, 0)).toBe(6);
  });
});

describe('reviewInline — the cards in the text (req-832)', () => {
  it('a card under each thread’s first passage, in the order of the text, and the top one', async () => {
    const { view: v, mountCard } = make();
    v.dispatch({ effects: setReviewMarks.of(MARKS) });
    await flush();
    expect(cards(v)).toEqual(['top', 'c1', 'c2']);
    expect(mountCard.mock.calls.map((call) => call[1])).toEqual([null, 'c1', 'c2']);
    // c1's first place is in the Goal paragraph: its card stands under that paragraph, before the Keys heading.
    const c1 = v.dom.querySelector('[data-review-card="c1"]')!;
    const heading = [...v.contentDOM.querySelectorAll('.cm-line')].find((line) => line.textContent === '## Keys')!;
    expect(c1.compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('nothing while the markup is hidden, the lane has the room, or no room is given; the cards go with it', async () => {
    const { view: v, disposed } = make();
    v.dispatch({ effects: setReviewMarks.of(MARKS) });
    await flush();
    v.dispatch({ effects: setReviewMarkup.of('hidden') });
    expect(cards(v)).toEqual([]);
    expect(disposed.sort()).toEqual(['c1', 'c2', 'top']);
    view?.destroy();
    const lane = make('lane').view;
    lane.dispatch({ effects: setReviewMarks.of(MARKS) });
    expect(cards(lane)).toEqual([]);
    view?.destroy();
    const none = make('none').view;
    none.dispatch({ effects: setReviewMarks.of(MARKS) });
    expect(cards(none)).toEqual([]);
  });

  it('a widget is kept while its thread is: the host draws it once', async () => {
    const { view: v, mountCard } = make();
    v.dispatch({ effects: setReviewMarks.of(MARKS) });
    await flush();
    v.dispatch({ changes: { from: 0, insert: 'x' } });
    v.dispatch({ effects: setReviewMarks.of(MARKS.map((m) => ({ ...m, from: m.from + 1, to: m.to + 1 }))) });
    await flush();
    expect(mountCard).toHaveBeenCalledTimes(3);
  });

  it('the bars and the dots stand in the left margin', async () => {
    const { view: v } = make();
    v.dispatch({ effects: setReviewMarks.of(MARKS) });
    await new Promise((resolve) => setTimeout(resolve, 50));
    const margin = v.scrollDOM.querySelector<HTMLElement>('.cm-review-inline-margin')!;
    expect(margin).not.toBeNull();
    expect(margin.style.display).toBe('block');
    expect(margin.querySelectorAll('.cm-review-bar').length).toBeGreaterThan(0);
    expect(margin.querySelectorAll('.cm-review-dot').length).toBe(1);
  });
});
