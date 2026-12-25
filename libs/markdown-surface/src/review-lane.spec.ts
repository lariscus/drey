// @vitest-environment jsdom
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, type BlockInfo } from '@codemirror/view';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LANE_CARD_PX, LANE_MARGIN_PX, LANE_PX, reviewLaneRoom, type ReviewLaneLayout } from './review-lane';
import { laneShownIn, reviewMarks, type ReviewMarksConfig, setReviewMarks, setReviewMarkup } from './review-marks';

/**
 * The lane beside the text (req-831, board A): it stands once the column has room, a
 * thread is open and the markup is not hidden; it tells the host where each thread's line is; a bar per changed
 * line and a dot per comment; the host's cards come with it and go with it.
 */

const TEXT = 'One line of a note.\nAnother line, longer than the first.\nA third.';
/** What a line is in a DOM without layout: 20 px each, so positions can be told apart. */
const LINE = 20;

let view: EditorView | null = null;
/** The lane's room, as the Markdown surface holds it: a compartment the host reconfigures. */
let room: Compartment;

/** The host's side of the lane, as the config takes it (`marks` and `shown` are the extension's own). */
interface Lane {
  shown(view: EditorView): boolean;
  onActivate(id: string): void;
  onHover(id: string | null): void;
  onLayout(layout: ReviewLaneLayout): void;
  mount(cards: HTMLElement, view: EditorView): () => void;
}

function make(): { view: EditorView; lane: Lane; config: ReviewMarksConfig } {
  const lane: Lane = {
    shown: vi.fn(() => false),
    onActivate: vi.fn(),
    onHover: vi.fn(),
    onLayout: vi.fn(),
    mount: vi.fn(() => vi.fn()),
  };
  const config: ReviewMarksConfig = {
    onActivate: vi.fn(),
    onMapped: vi.fn(),
    attach: vi.fn(() => () => undefined),
    lane,
  };
  room = new Compartment();
  view = new EditorView({ state: EditorState.create({ doc: TEXT, extensions: [reviewMarks(config), room.of(reviewLaneRoom.of(false))] }), parent: document.body });
  stubLines(view);
  return { view, lane, config };
}

/** jsdom lays nothing out: every line is `LINE` px, from the top of the document. */
function stubLines(view: EditorView): void {
  vi.spyOn(view, 'lineBlockAt').mockImplementation((pos: number): BlockInfo => {
    const doc = view.state.doc;
    const line = doc.lineAt(Math.min(Math.max(0, pos), doc.length));
    return { from: line.from, to: line.to, length: line.length, height: LINE, top: (line.number - 1) * LINE, bottom: line.number * LINE, type: 1, widget: null, widgetLineBreaks: 0 };
  });
}

it('takes the room of the marker strip in the same step as the marks, so the text is not wrapped twice', () => {
  const { view } = make();
  const margin = (): string => view.scrollDOM.style.marginRight;
  view.dispatch({ effects: setReviewMarks.of([{ id: 'c', from: 0, to: 3, kind: 'suggestion', proposed: 'x', tracked: true }]) });
  expect(margin()).toBe('10px');
  view.dispatch({ effects: setReviewMarks.of([]) });
  expect(margin()).toBe('');
  // A lane without a strip keeps the same room.
  view.dispatch({ effects: [setReviewMarks.of([{ id: 'c', from: 0, to: 3, kind: 'comment' }]), room.reconfigure(reviewLaneRoom.of(true))] });
  expect(view.dom.getAttribute('data-review-lane')).toBe('on');
  expect(getComputedStyle(view.scrollDOM).marginRight).toBe('10px');
});

afterEach(() => {
  view?.destroy();
  view = null;
});

/** The microtask that mounts the host's cards, then CodeMirror's own measure (a frame) that places the bars, the dots and the threads. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 80));
}

const laneOf = (v: EditorView): HTMLElement => v.scrollDOM.querySelector('.cm-review-lane') as HTMLElement;
const itemsOf = (layout: ReviewLaneLayout | undefined): { id: string; top: number }[] => [...(layout?.items ?? [])];
/** A change on the second line's first word, and a comment on the third line's first word. */
const SECOND = TEXT.indexOf('Another');
const THIRD = TEXT.indexOf('A third');
const MARKS = [
  { id: 's1', from: SECOND, to: SECOND + 7, kind: 'suggestion', proposed: 'One more', tracked: true },
  { id: 'c1', from: THIRD, to: THIRD + 7, kind: 'comment' },
] as const;

describe('the lane (req-831)', () => {
  it('is a child of the scroller after the text, and hidden while the column has no room', () => {
    const { view } = make();
    const lane = laneOf(view);
    expect(lane.parentElement).toBe(view.scrollDOM);
    expect(lane.previousElementSibling).toBe(view.contentDOM);
    expect(lane.style.display).toBe('none');
    expect(lane.querySelector('.cm-review-lane-margin')).not.toBeNull();
    expect(lane.querySelector('.cm-review-lane-cards')?.className).toBe('cm-review-lane-cards');
  });

  it('stands once the column has room, a thread is open and the markup is not hidden', () => {
    const { view } = make();
    const shown = (): boolean => laneShownIn(view.state);
    view.dispatch({ effects: setReviewMarks.of(MARKS) });
    expect(shown()).toBe(false);
    view.dispatch({ effects: room.reconfigure(reviewLaneRoom.of(true)) });
    expect(shown()).toBe(true);
    expect(laneOf(view).style.display).toBe('block');
    expect(view.dom.getAttribute('data-review-lane')).toBe('on');
    view.dispatch({ effects: setReviewMarkup.of('all') });
    expect(shown()).toBe(true);
    view.dispatch({ effects: setReviewMarkup.of('hidden') });
    expect(shown()).toBe(false);
    expect(laneOf(view).style.display).toBe('none');
    expect(view.dom.getAttribute('data-review-lane')).toBe(null);
    // The last thread gone: no lane.
    view.dispatch({ effects: [setReviewMarkup.of('simple'), setReviewMarks.of([])] });
    expect(shown()).toBe(false);
  });

  it('mounts the host into the lane for the cards and takes it away when the lane goes', async () => {
    const { view, lane } = make();
    view.dispatch({ effects: [setReviewMarks.of(MARKS), room.reconfigure(reviewLaneRoom.of(true))] });
    await settle();
    expect(lane.mount).toHaveBeenCalledTimes(1);
    const [cards, mountedView] = vi.mocked(lane.mount).mock.calls[0]!;
    expect(cards.className).toBe('cm-review-lane-cards');
    expect(cards.parentElement).toBe(laneOf(view));
    expect(mountedView).toBe(view);
    const unmount = vi.mocked(lane.mount).mock.results[0]!.value;
    view.dispatch({ effects: room.reconfigure(reviewLaneRoom.of(false)) });
    expect(unmount).toHaveBeenCalledTimes(1);
    view.dispatch({ effects: room.reconfigure(reviewLaneRoom.of(true)) });
    await settle();
    expect(lane.mount).toHaveBeenCalledTimes(2);
  });

  it('tells the host where each thread’s first line stands, in the document’s own coordinates, and only when that moved', async () => {
    const { view, lane } = make();
    view.dispatch({ effects: [setReviewMarks.of(MARKS), room.reconfigure(reviewLaneRoom.of(true))] });
    await settle();
    // The lane starts at the top of the scroller; the document starts under its own padding.
    const origin = view.documentTop;
    expect(itemsOf(vi.mocked(lane.onLayout).mock.lastCall?.[0])).toEqual([
      { id: 's1', top: origin + LINE },
      { id: 'c1', top: origin + 2 * LINE },
    ]);
    const calls = vi.mocked(lane.onLayout).mock.calls.length;
    // Scrolling moves nothing in the document's coordinates.
    view.scrollDOM.scrollTop = 3;
    view.scrollDOM.dispatchEvent(new Event('scroll'));
    await settle();
    expect(vi.mocked(lane.onLayout).mock.calls.length).toBe(calls);
    // An edit above the threads moves them.
    view.dispatch({ changes: { from: 0, insert: 'A line before.\n' } });
    await settle();
    expect(itemsOf(vi.mocked(lane.onLayout).mock.lastCall?.[0])).toEqual([
      { id: 's1', top: origin + 2 * LINE },
      { id: 'c1', top: origin + 3 * LINE },
    ]);
  });

  it('draws a bar per changed line and a dot per comment, each with its thread', async () => {
    const { view } = make();
    view.dispatch({ effects: [setReviewMarks.of(MARKS), room.reconfigure(reviewLaneRoom.of(true))] });
    await settle();
    const margin = laneOf(view).querySelector('.cm-review-lane-margin')!;
    const [bar, dot] = [...margin.children] as HTMLElement[];
    expect(margin.children.length).toBe(2);
    expect(bar.className).toBe('cm-review-bar');
    expect(bar.dataset['reviewId']).toBe('s1');
    expect(bar.style.height).toBe(`${LINE}px`);
    expect(dot.className).toBe('cm-review-dot');
    expect(dot.dataset['reviewId']).toBe('c1');
  });

  it('is a card only for a settled thread: no bar, no dot, no thread told to the host', async () => {
    const { view, lane } = make();
    view.dispatch({ effects: [setReviewMarks.of([{ ...MARKS[0], settled: true }]), room.reconfigure(reviewLaneRoom.of(true))] });
    await settle();
    expect(laneOf(view).style.display).toBe('block');
    expect(laneOf(view).querySelector('.cm-review-bar, .cm-review-dot')).toBeNull();
    expect(itemsOf(vi.mocked(lane.onLayout).mock.lastCall?.[0])).toEqual([]);
  });

  it('reports the bar or the dot under the pointer, and a click on one activates its thread', async () => {
    const { view, lane, config } = make();
    view.dispatch({ effects: [setReviewMarks.of(MARKS), room.reconfigure(reviewLaneRoom.of(true))] });
    await settle();
    const bar = laneOf(view).querySelector<HTMLElement>('.cm-review-bar')!;
    bar.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
    expect(lane.onHover).toHaveBeenLastCalledWith('s1');
    bar.dispatchEvent(new MouseEvent('pointerout', { bubbles: true, relatedTarget: document.body }));
    expect(lane.onHover).toHaveBeenLastCalledWith(null);
    bar.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    expect(config.onActivate).toHaveBeenCalledWith('s1');
  });

  it('leaves the card alone that the pointer reaches from a bar', async () => {
    const { view, lane } = make();
    view.dispatch({ effects: [setReviewMarks.of(MARKS), room.reconfigure(reviewLaneRoom.of(true))] });
    await settle();
    const bar = laneOf(view).querySelector<HTMLElement>('.cm-review-bar')!;
    const card = laneOf(view).querySelector<HTMLElement>('.cm-review-lane-cards')!;
    const heard: (string | null)[] = [];
    vi.mocked(lane.onHover).mockImplementation((id) => void heard.push(id));
    card.addEventListener('pointerenter', () => lane.onHover('card')); // the host's card says so itself
    // The order in which a browser sends them.
    bar.dispatchEvent(new MouseEvent('pointerover', { bubbles: true }));
    bar.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    bar.dispatchEvent(new MouseEvent('pointerout', { bubbles: true, relatedTarget: card }));
    card.dispatchEvent(new MouseEvent('pointerover', { bubbles: true, relatedTarget: bar }));
    card.dispatchEvent(new MouseEvent('pointerenter', { relatedTarget: bar }));
    bar.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: card }));
    card.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: bar }));
    expect(heard).toEqual(['s1', null, 'card']);
  });

  it('has the measures of the board: 16 of margin, a 256 card, 16 for the marker strip and the scrollbar', () => {
    expect(LANE_MARGIN_PX).toBe(16);
    expect(LANE_CARD_PX).toBe(256);
    expect(LANE_PX).toBe(LANE_MARGIN_PX + LANE_CARD_PX + 16);
  });

  it('grows with a wide column: a third of it, so never wider than the text, and a card at most 640', async () => {
    const { LANE_BASIS, LANE_CARD_MAX_PX, LANE_SHARE } = await import('./review-lane');
    expect(LANE_CARD_MAX_PX).toBe(640);
    expect(parseFloat(LANE_SHARE)).toBeLessThan(50);
    expect(LANE_BASIS).toBe('clamp(272px, 33.333%, 656px)');
  });
});
