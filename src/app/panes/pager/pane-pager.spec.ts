// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import { DreyApi } from '../../../../shared/ipc-api';
import { PaneService } from '../pane.service';
import { AreaRow } from './area-row';
import { PagerService } from './pager.service';
import { PanePager } from './pane-pager';

/** The document area wide enough for three readable columns of 768 px. */
const THREE = 3 * 769 - 1;

describe('PanePager: the columns of the band (req-767)', () => {
  let panes: PaneService;
  let pager: PagerService;

  beforeEach(() => {
    window.dreyApi = { listTags: () => Promise.resolve([]) } as unknown as DreyApi;
    TestBed.configureTestingModule({ imports: [PanePager] });
    panes = TestBed.inject(PaneService);
    pager = TestBed.inject(PagerService);
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  const render = (): HTMLElement => {
    const fixture = TestBed.createComponent(PanePager);
    fixture.detectChanges();
    TestBed.tick();
    pager.setAreaWidth(THREE);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };

  it('at the first document of the band no column is empty: the band stops there (req-775)', () => {
    panes.open('a.md');
    panes.open('b.md');
    panes.open('c.md');
    panes.setActive(panes.band()[0]);
    const host = render();
    const slots = Array.from(host.querySelectorAll('.columns > .column'));
    expect(slots.map((slot) => slot.classList.contains('gap'))).toEqual([false, false, false]);
    expect(host.querySelectorAll('.columns .seam').length).toBe(2);
    expect(slots.every((slot) => slot.querySelector('app-pane-leaf') !== null)).toBe(true);
  });

  it('puts the writing frame on the column of the caret, from two columns on, and a click there moves the caret and not the band', () => {
    panes.open('a.md');
    panes.open('b.md');
    panes.open('c.md');
    panes.setActive(panes.band()[1]);
    panes.focus(panes.band()[1]);
    const host = render();
    const columns = Array.from(host.querySelectorAll<HTMLElement>('.columns > .column'));
    expect(columns.map((column) => column.classList.contains('frame'))).toEqual([false, true, false]);
    columns[2].querySelector('app-pane-leaf')?.dispatchEvent(new Event('mousedown'));
    expect(panes.middlePath()).toBe('b.md');
    expect(panes.focusedPane()?.active).toBe('c.md');
  });

  it('gives no column a width of its own: the worked column is marked by its frame alone, where the lane has room too (D-212)', () => {
    panes.open('a.md');
    panes.open('b.md');
    const fixture = TestBed.createComponent(PanePager);
    fixture.detectChanges();
    TestBed.tick();
    pager.setAreaWidth(1834); // 2560 with both docks: two columns, room for the lane in either
    const host = fixture.nativeElement as HTMLElement;
    for (const at of [0, 1, 0]) {
      panes.focus(panes.band()[at]);
      fixture.detectChanges();
      const columns = Array.from(host.querySelectorAll<HTMLElement>('.columns > .column'));
      expect(pager.laneKey()).toBe(panes.band()[at]);
      expect(columns.map((column) => column.classList.contains('frame'))).toEqual([at === 0, at === 1]);
      expect(columns.map((column) => column.className.replace(/\bframe\b/, '').trim())).toEqual(['column', 'column']);
    }
  });

  it("a click into a diagram's iframe reaches the document as the window's blur with the iframe as its active element: that column takes the focus (D-193)", () => {
    panes.open('a.md');
    panes.open('b.md');
    panes.open('c.md');
    panes.setActive(panes.band()[1]);
    panes.focus(panes.band()[1]); // he writes in the middle
    const fixture = TestBed.createComponent(AreaRow);
    fixture.detectChanges();
    TestBed.tick();
    pager.setAreaWidth(THREE);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const frames = (): boolean[] =>
      Array.from(host.querySelectorAll<HTMLElement>('.columns > .column')).map((column) =>
        column.classList.contains('frame'),
      );

    // The draw.io editor of the left column's document: the click in it fires no mousedown here, the window only
    // loses its focus, and the iframe is the document's active element from then on.
    const frame = document.createElement('iframe');
    frame.tabIndex = 0; // jsdom focuses an element by its tabindex only; a browser focuses an iframe by itself
    host.querySelector('.columns > .column app-pane-leaf')!.appendChild(frame);
    frame.focus();
    expect(document.activeElement).toBe(frame);
    window.dispatchEvent(new Event('blur'));
    expect(panes.focusedId()).toBe(panes.band()[0]);
    expect(panes.middlePath()).toBe('b.md'); // the band did not move
    fixture.detectChanges();
    expect(frames()).toEqual([true, false, false]);

    // A window that loses its focus to another program moves nothing: no iframe is the active element then.
    panes.focus(panes.band()[1]);
    frame.blur();
    window.dispatchEvent(new Event('blur'));
    expect(panes.focusedId()).toBe(panes.band()[1]);
  });

  it('draws an area for each he divided off, with a line between them, and one writing frame', () => {
    panes.open('a.md');
    panes.open('b.md');
    panes.open('c.md');
    const fixture = TestBed.createComponent(AreaRow);
    fixture.detectChanges();
    TestBed.tick();
    pager.setAreaWidth(1201);
    pager.divideRight();
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const framed = (): boolean[] => Array.from(host.querySelectorAll('app-pane-pager')).map((area) => area.querySelector('.column.frame') !== null);
    expect(host.querySelectorAll('app-seam .seam').length).toBe(1);
    expect(framed()).toEqual([false, true]);
    panes.open('a.md');
    fixture.detectChanges();
    expect(framed()).toEqual([true, false]);
    pager.setAreaWidth(800);
    fixture.detectChanges();
    expect(framed()).toEqual([false]); // one column on the screen
  });

  it('has no name button, no picker and no pin on a column', () => {
    panes.open('a.md');
    const host = render();
    expect(host.querySelector('.column-name, .column-pin, app-column-picker-menu')).toBeNull();
  });
});
