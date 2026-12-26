import { TestBed } from '@angular/core/testing';
import { PaneService } from '../pane.service';
import { PagerService } from './pager.service';

/** The document each slot shows, left to right; `-` for an empty slot. */
const shown = (panes: PaneService, pager: PagerService): string[] =>
  pager.current().slots().map((id) => (id === null ? '-' : (panes.pane(id)?.active ?? '?')));

const caretDoc = (panes: PaneService): string | null => panes.focusedPane()?.active ?? null;

/** The document area beside the default docks (rail 44, docks 320 + 360 and their seams) and without them. */
const area = (window: number, docks: boolean): number => window - 44 - (docks ? 682 : 0);

const BAND = ['garden', 'barrel', 'seeds', 'meeting', 'inbox', 'compost'];

describe('PagerService: the fixed aperture (req-763)', () => {
  let panes: PaneService;
  let pager: PagerService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    panes = TestBed.inject(PaneService);
    pager = TestBed.inject(PagerService);
    BAND.forEach((doc) => panes.open(doc));
  });

  /** The document at band index `at` in the middle, the caret in it. */
  const at = (index: number): void => pager.current().focusIndex(index);

  it('is the document area at every width: one slot under two readable columns, no slider', () => {
    pager.setAreaWidth(area(1360, true));
    expect(pager.count()).toBe(1);
    expect(pager.current().sliderShown()).toBe(false);
    expect(shown(panes, pager)).toEqual(['compost']);
  });

  it.each([
    [1920, true, 1, 1],
    [2300, true, 2, 3],
    [2560, true, 2, 4],
    [2560, false, 3, 5],
    [3840, true, 4, 6],
  ])('at a window of %i px (docks: %s) has %i slots, and the slider goes to %i', (window, docks, count, most) => {
    pager.setAreaWidth(area(window, docks));
    expect(pager.count()).toBe(count);
    expect(pager.current().maxColumns()).toBe(most);
  });

  it('lays the slots around the active document; the band stops at its ends, no slot empty (req-775)', () => {
    pager.setAreaWidth(area(2560, false)); // three
    at(2);
    expect(shown(panes, pager)).toEqual(['barrel', 'seeds', 'meeting']);
    at(0);
    expect(shown(panes, pager)).toEqual(['garden', 'barrel', 'seeds']);
    at(5);
    expect(shown(panes, pager)).toEqual(['meeting', 'inbox', 'compost']);
  });

  it('with two slots the active document is the left one; at the last it stands in the right slot', () => {
    pager.setAreaWidth(area(2300, true));
    at(0);
    expect(shown(panes, pager)).toEqual(['garden', 'barrel']);
    at(5);
    expect(shown(panes, pager)).toEqual(['inbox', 'compost']);
  });

  it('at the first document the slots show the band from it, the active one in the left slot', () => {
    pager.setAreaWidth(area(2560, false));
    at(0);
    expect(pager.current().slots()).toEqual(panes.band().slice(0, 3));
  });

  it('the arrows pull one document, are dead once the end they point to is in view, and keep the caret while it stays in view', () => {
    pager.setAreaWidth(area(2560, false));
    at(2); // barrel, seeds, meeting
    panes.focus(panes.band()[3]); // he writes in the right column
    expect(pager.current().canPrevious()).toBe(true);
    expect(pager.current().turn(1)).toBe(true); // seeds, meeting, inbox
    expect([panes.middlePath(), caretDoc(panes)]).toEqual(['meeting', 'meeting']);
    panes.focus(panes.band()[2]); // the left column now
    expect(pager.current().turn(1)).toBe(true); // meeting, inbox, compost
    expect([panes.middlePath(), caretDoc(panes)]).toEqual(['inbox', 'inbox']); // seeds left the aperture
    expect(pager.current().canNext()).toBe(false); // compost, the last, is in view
    expect(pager.current().turn(1)).toBe(false);
    expect(panes.middlePath()).toBe('inbox');
    at(1);
    expect(pager.current().canPrevious()).toBe(false); // garden, the first, is in view
    expect(pager.current().turn(-1)).toBe(false);
  });

  it('Ctrl+Alt+arrow near an end makes the neighbour active without pulling the band past its end (req-775)', () => {
    pager.setAreaWidth(area(2560, false));
    at(1);
    pager.focusNeighbour(-1);
    expect(panes.middlePath()).toBe('garden');
    expect(shown(panes, pager)).toEqual(['garden', 'barrel', 'seeds']);
    pager.current().focusIndex(5);
    expect(shown(panes, pager)).toEqual(['meeting', 'inbox', 'compost']);
    expect(caretDoc(panes)).toBe('compost');
  });

  it('Ctrl+Alt+arrow pulls one document and puts the caret into the middle column', () => {
    pager.setAreaWidth(area(2560, false));
    at(2);
    panes.focus(panes.band()[1]);
    pager.focusNeighbour(1);
    expect([panes.middlePath(), caretDoc(panes)]).toEqual(['meeting', 'meeting']);
    at(5);
    pager.focusNeighbour(1);
    expect(panes.middlePath()).toBe('compost');
  });

  it('a click into a side column moves the caret and not the band; the frame follows the caret from two columns on', () => {
    pager.setAreaWidth(area(2560, false));
    at(2);
    const right = panes.band()[3];
    panes.focus(right);
    expect(panes.middlePath()).toBe('seeds');
    expect(pager.current().frameKey()).toBe(right);
    pager.setAreaWidth(area(1360, true));
    expect(pager.current().frameKey()).toBeNull();
  });

  it('the frame stays on the document while the caret is in a panel standing as a tab (req-853)', () => {
    pager.setAreaWidth(area(2560, false));
    at(2);
    const doc = panes.band()[2];
    panes.focus(doc);
    expect(pager.current().frameKey()).toBe(doc); // drawn: the band reads it on every change
    panes.open('panel://assistant');
    const panel = panes.paneIdFor('panel://assistant')!;
    panes.focus(panel);
    expect(pager.current().slots()).toContain(panel);
    expect(pager.current().frameKey()).toBe(doc);
    panes.focus(panes.band()[1]);
    expect(pager.current().frameKey()).toBe(panes.band()[1]);
  });

  it('a change of the count keeps the active document and lays the slots anew', () => {
    pager.setAreaWidth(area(3840, true)); // four
    at(3);
    expect(shown(panes, pager)).toEqual(['seeds', 'meeting', 'inbox', 'compost']);
    pager.setAreaWidth(area(2300, true)); // two
    expect(shown(panes, pager)).toEqual(['meeting', 'inbox']);
    pager.setAreaWidth(area(3840, true));
    expect(shown(panes, pager)).toEqual(['seeds', 'meeting', 'inbox', 'compost']);
  });

  it('the slider: a fixed count kept by a wider window, at the readable columns as many as fit', () => {
    pager.setAreaWidth(area(2560, false)); // three fit
    pager.current().setColumns(2);
    expect(pager.count()).toBe(2);
    expect(panes.wanted()).toBe(2);
    pager.setAreaWidth(area(3840, false));
    expect(pager.count()).toBe(2);
    pager.current().setColumns(4);
    expect(panes.wanted()).toBeNull();
    expect(pager.count()).toBe(4);
  });

  it('the slider past the readable columns: narrower ones, as many as the width gives, until it is moved back', () => {
    pager.setAreaWidth(area(3840, true)); // four readable
    pager.current().setColumns(5);
    expect(pager.count()).toBe(5);
    expect(pager.current().widths().every((width) => width >= 420)).toBe(true);
    pager.setAreaWidth(area(2300, true));
    expect(pager.count()).toBe(3);
    pager.setAreaWidth(area(3840, true));
    expect(pager.count()).toBe(5);
    panes.closeEverywhere('compost');
    panes.open('new');
    expect(pager.count()).toBe(5);
    pager.current().setColumns(4);
    expect(pager.count()).toBe(4);
    pager.setAreaWidth(area(2300, true));
    expect(pager.count()).toBe(2);
  });

  it('ends the slider at the open documents', () => {
    pager.setAreaWidth(area(3840, false));
    ['barrel', 'seeds', 'meeting', 'inbox', 'compost'].forEach((d) => panes.closeEverywhere(d));
    expect([pager.current().maxColumns(), pager.count()]).toEqual([1, 1]);
    panes.open('barrel');
    expect(pager.count()).toBe(2);
    expect(shown(panes, pager)).toEqual(['garden', 'barrel']);
  });

  it('an opened document enters after the active one and stands in the middle with the caret', () => {
    pager.setAreaWidth(area(2560, false));
    at(1);
    panes.open('new');
    expect(shown(panes, pager)).toEqual(['barrel', 'new', 'seeds']);
    expect(caretDoc(panes)).toBe('new');
  });

  it('a view leads the band with its documents', () => {
    pager.setAreaWidth(area(2300, true));
    pager.lead(['inbox', 'garden']);
    expect(shown(panes, pager)).toEqual(['inbox', 'garden']);
  });

  it('shows the lane in the column he works in where its 288 px leave room, in none where they do not (req-831)', () => {
    // 1360 with both docks (634): too little for text and a lane — the cards stand in the text.
    pager.setAreaWidth(area(1360, true));
    expect(pager.laneKey()).toBeNull();
    // 1360 with the right dock open (955): one column, the lane in it.
    pager.setAreaWidth(955);
    expect(pager.laneKey()).toBe(pager.current().slots()[0]);
    // 2560 with both docks: two columns, the lane in the focused one — the column he works in.
    pager.setAreaWidth(area(2560, true));
    expect(pager.count()).toBe(2);
    at(1);
    expect(pager.laneKey()).toBe(pager.current().frameKey());
    expect(pager.laneKey()).toBe(panes.focusedId());
    // 3840 with both docks (3114): four columns, no slack for the lane.
    pager.setAreaWidth(area(3840, true));
    expect(pager.count()).toBe(4);
    expect(pager.laneKey()).toBeNull();
  });

  it('a dragged line: the number of columns stands still until it is let go, then follows the window; the widths never change it', () => {
    pager.setAreaWidth(1601);
    const held = pager.current().holdSeam(0)!;
    held.moveTo(200);
    expect(pager.current().widths()).toEqual([1000, 600]);
    pager.setAreaWidth(area(2560, false)); // room for three
    expect(pager.count()).toBe(2);
    expect(panes.shares()).toEqual({}); // kept only when it is let go
    held.release();
    expect(panes.shares()).toEqual({ 2: [0.625, 0.375] });
    expect(pager.count()).toBe(3);
    expect(new Set(pager.current().widths()).size).toBe(1); // three columns have widths of their own
    pager.setAreaWidth(1601);
    expect([pager.count(), ...pager.current().widths()]).toEqual([2, 1000, 600]);
    pager.current().evenSeam(0);
    expect(panes.shares()).toEqual({});
  });

  it('the lane stands in the wide column and not in the narrow one', () => {
    pager.setAreaWidth(1601);
    pager.current().nudgeSeam(0, 200);
    panes.focus(pager.current().slots()[0]!);
    expect(pager.laneKey()).toBe(pager.current().slots()[0]);
    panes.focus(pager.current().slots()[1]!);
    expect(pager.laneKey()).toBeNull();
  });
});

describe('PagerService: areas (ADR-0156)', () => {
  let panes: PaneService;
  let pager: PagerService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    panes = TestBed.inject(PaneService);
    pager = TestBed.inject(PagerService);
    BAND.forEach((doc) => panes.open(doc));
  });

  const caret = (doc: string): void => panes.open(doc);
  const rows = (): string[][] => pager.areas().map((area) => area.slots().map((id) => panes.pane(id ?? '')?.active ?? '-'));

  it('cuts the last column off where it stands, and takes half for any other document', () => {
    pager.setAreaWidth(1601);
    pager.current().nudgeSeam(0, 200);
    caret('compost');
    pager.divideRight();
    expect(pager.drawn().map(({ widthPx }) => Math.round(widthPx))).toEqual([1000, 600]);
    expect(rows().map((columns) => columns.length)).toEqual([1, 1]);
  });

  it('each area has its own columns, its own widths and its own pair beside', () => {
    pager.setAreaWidth(3500);
    pager.current().setColumns(2);
    caret('meeting');
    pager.divideRight();
    caret('compost');
    pager.divideRight();
    caret('garden');
    pager.openBeside(1);
    expect(pager.areas().map((area) => area.count())).toEqual([2, 1, 1]);
    expect(pager.areas().map((area) => area.frameKey() !== null)).toEqual([true, false, false]);
  });

  it('the reasons why it does nothing', () => {
    pager.setAreaWidth(700);
    expect(pager.divideReason('right')).toBe('no-room');
    pager.setAreaWidth(1300);
    expect(pager.divideReason('right')).toBeNull();
    pager.divideRight();
    expect(pager.divideReason('right')).toBe('one-tab');
    panes.detachToDock(panes.paneIdFor('garden')!, 'right');
    panes.open('garden');
    expect(pager.divideReason('right')).toBe('docked');
  });

  it('areas that join in a narrow window come back at the widths they had; a held line stores nothing before it is let go', () => {
    pager.setAreaWidth(1201);
    pager.divideRight();
    const before = panes.areas();
    const held = pager.lines.hold({ column: 0, below: null })!;
    held.moveTo(5000);
    expect(pager.drawn().map(({ widthPx }) => Math.round(widthPx))).toEqual([780, 420]);
    expect(panes.areas()).toBe(before);
    held.release();
    pager.setAreaWidth(700);
    expect(rows()).toEqual([['compost']]);
    pager.current().focusNeighbour(-1);
    expect(panes.focusedPane()?.active).toBe('inbox');
    pager.setAreaWidth(1201);
    expect(pager.drawn().map(({ widthPx }) => Math.round(widthPx))).toEqual([780, 420]);
    expect(rows()).toEqual([['inbox'], ['compost']]);
  });

  it('beside is the area to the right at the same height; Resize finds a line of each direction', () => {
    pager.setAreaWidth(1201);
    pager.setAreaHeight(900);
    pager.divideRight();
    expect(pager.divideReason('down')).toBe('one-tab');
    panes.open('low');
    pager.divideDown();
    expect(pager.columns().map(({ areas }) => areas.length)).toEqual([1, 2]);
    expect(pager.lines.meant()).toBe(0);
    expect(pager.lines.meant('y')).toBe(1);
    panes.open('garden');
    expect(pager.lines.meant('y')).toBe(-1);
    const right = pager.columns()[1].areas;
    expect(pager.besideOf(panes.focusedId(), 'right')?.id).toBe(right[1].id);
    pager.lines.hold({ column: 1, below: 0 })!.moveTo(100);
    expect(pager.besideOf(panes.focusedId(), 'right')?.id).toBe(right[0].id);
    expect(pager.besideOf(panes.paneIdFor('low')!, 'right')).toBeNull();
  });
  it('a tab goes to the area beside it, after the document active there; where none stands to a new one', () => {
    pager.setAreaWidth(1262);
    pager.setAreaHeight(900);
    caret('garden');
    expect(pager.moveReason('left')).toBeNull();
    pager.moveTab('left');
    expect(rows()).toEqual([['garden'], ['barrel']]);
    expect(pager.moveReason('left')).toBe('one-tab');
    expect(pager.moveReason('up')).toBe('one-tab');
    caret('seeds');
    pager.moveTab('left');
    expect(panes.areas().map(({ band }) => band.map((id) => panes.pane(id)!.active))).toEqual([['garden', 'seeds'], ['barrel', 'meeting', 'inbox', 'compost']]);
    pager.setAreaWidth(1261);
    expect(pager.moveReason('left')).toBe('no-room');
    pager.moveTab('left');
    expect(panes.areas()).toHaveLength(2);
    pager.moveTab('up');
    expect(rows()).toEqual([['seeds'], ['garden'], ['meeting']]);
  });
});
