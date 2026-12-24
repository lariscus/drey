// @vitest-environment jsdom
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { BandBar } from './band-bar';
import { EditorService } from '../services/editor.service';
import { PaneService } from '../panes';
import { PagerService } from '../panes';
import { KeybindingService } from '../keybindings';
import { DreyApi } from '../../../shared/ipc-api';

/** The document area's width for `columns` readable columns of 768 and their seams. */
const areaFor = (columns: number): number => columns * 769 - 1;

describe('BandBar (req-766)', () => {
  let fixture: ComponentFixture<BandBar>;
  let editor: EditorService;
  let panes: PaneService;
  let pager: PagerService;
  let el: HTMLElement;

  beforeEach(async () => {
    localStorage.clear();
    const fakeApi: Partial<DreyApi> = {
      readVaultFile: (p: string) => Promise.resolve({ content: `body of ${p}`, modifiedMs: 1 }),
      writeVaultFile: () => Promise.resolve(2),
    };
    window.dreyApi = fakeApi as DreyApi;
    await TestBed.configureTestingModule({ imports: [BandBar] }).compileComponents();
    editor = TestBed.inject(EditorService);
    panes = TestBed.inject(PaneService);
    pager = TestBed.inject(PagerService);
    for (const p of ['a.md', 'b.md', 'c.md', 'd.md', 'e.md']) {
      await editor.openFile(p, undefined, { keepFocused: true });
    }
    fixture = TestBed.createComponent(BandBar);
    el = fixture.nativeElement as HTMLElement;
    // jsdom lays out nothing: the bar is 634 px wide, as on the board's small window.
    Object.defineProperty(el, 'clientWidth', { configurable: true, value: 634 });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    document.querySelectorAll('.drag-overlay, .tab-drag-ghost').forEach((e) => e.remove());
  });

  const names = (): string[] =>
    [...el.querySelectorAll('.strip .tab .name')].map((n) => n.textContent ?? '');
  const tab = (name: string): HTMLElement =>
    [...el.querySelectorAll<HTMLElement>('.strip .tab')].find((t) => t.querySelector('.name')?.textContent === name)!;
  const press = (target: HTMLElement): void => {
    target.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 5, clientY: 0 }));
    window.dispatchEvent(new MouseEvent('mouseup'));
    target.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();
  };
  const strip = (): HTMLElement => el.querySelector<HTMLElement>('.strip')!;
  /** The first tab's left edge in the bar. */
  const firstLeft = (): number => parseFloat(strip().style.left) + 28;
  /** The open card drawn over the strip: name, classes and where it stands. */
  const over = (): Array<{ name: string; classes: string[]; left: number }> =>
    [...el.querySelectorAll<HTMLElement>('.tab.over')].map((card) => ({
      name: card.querySelector('.name')?.textContent ?? '',
      classes: [...card.classList],
      left: parseFloat(card.style.left),
    }));
  const cards = (): Array<[string, string[]]> => over().map((card) => [card.name, card.classes]);
  const rightMenu = (target: HTMLElement): HTMLButtonElement[] => {
    target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 20, clientY: 20 }));
    fixture.detectChanges();
    return [...el.querySelectorAll<HTMLButtonElement>('.ctx-menu > button')];
  };

  it('draws the band in its order, equal tabs, the active one the middle on the content surface', () => {
    expect(names()).toEqual(['a.md', 'b.md', 'c.md', 'd.md', 'e.md']);
    expect(panes.middlePath()).toBe('e.md');
    expect(tab('e.md').classList.contains('active')).toBe(true);
    expect(tab('a.md').classList.contains('active')).toBe(false);
    const widths = new Set([...el.querySelectorAll<HTMLElement>('.strip .tab')].map((t) => t.style.width));
    expect([...widths]).toEqual(['142px']); // the least: five do not fit
    // the active tab stands in the middle of the bar: its centre at 317
    const left = parseFloat(strip().style.left) + 28 + 4 * 144;
    expect(left + 71).toBeCloseTo(317, 0);
  });

  it('one column: the open card is the single view\'s open tab over the strip, and nothing is outlined (req-796)', () => {
    expect(cards()).toEqual([['e.md', ['tab', 'active', 'over']]]);
    expect(over()[0]?.left).toBe(firstLeft() + 4 * 144); // at the place its copy in the strip keeps, unseen
    expect(tab('e.md').classList.contains('away')).toBe(true);
    expect(el.querySelector('.tab.outline')).toBeNull();
  });

  it('three columns, writing in the middle: the neighbours in view on the fill, the outline on the open card alone', () => {
    pager.setAreaWidth(areaFor(3));
    panes.activate(panes.band()[2], 'c.md');
    fixture.detectChanges();
    expect(tab('b.md').classList.contains('inv')).toBe(true);
    expect(tab('d.md').classList.contains('inv')).toBe(true);
    expect(tab('a.md').classList.contains('inv')).toBe(false);
    expect(tab('a.md').classList.contains('sep')).toBe(false); // its right neighbour is in view
    expect(cards()).toEqual([['c.md', ['tab', 'active', 'over', 'outline']]]);
  });

  it('a click into the right column moves the band not: the open card goes to the document he activated, outlined (D-193)', () => {
    pager.setAreaWidth(areaFor(3));
    panes.activate(panes.band()[2], 'c.md');
    fixture.detectChanges();
    panes.focus(panes.band()[3]); // a click into the right column
    fixture.detectChanges();
    expect(panes.middlePath()).toBe('c.md'); // the band did not move
    expect(cards()).toEqual([['d.md', ['tab', 'active', 'over', 'outline']]]); // the open card: where he works
    expect(over()[0]?.left).toBe(firstLeft() + 3 * 144); // at its column's slot, where its copy in the strip keeps the place
    expect(tab('d.md').classList.contains('away')).toBe(true);
    // the active entry's tab, the middle: a neighbour in view on the fill now
    expect(tab('c.md').classList.contains('away')).toBe(false);
    expect(tab('c.md').classList.contains('inv')).toBe(true);
    expect(tab('c.md').classList.contains('active')).toBe(false);

    // a plain click on the open card pulls nothing, as on any active tab
    press(el.querySelector<HTMLElement>('.tab.over')!);
    expect(panes.middlePath()).toBe('c.md');
    expect(panes.focusedId()).toBe(panes.band()[3]);
    expect(cards()).toEqual([['d.md', ['tab', 'active', 'over', 'outline']]]);

    panes.focus(panes.band()[2]); // back in the middle: the open card is the middle one again
    fixture.detectChanges();
    expect(cards()).toEqual([['c.md', ['tab', 'active', 'over', 'outline']]]);
    expect(tab('d.md').classList.contains('away')).toBe(false);
    expect(tab('d.md').classList.contains('inv')).toBe(true);
  });

  it('the wheel carries the open card\'s place past an edge while he works in a side column: it is held inside the strip, never cut (D-193)', async () => {
    for (const p of ['f.md', 'g.md', 'h.md', 'i.md', 'j.md', 'k.md', 'l.md']) {
      await editor.openFile(p, undefined, { keepFocused: true });
    }
    pager.setAreaWidth(areaFor(3));
    panes.activate(panes.band()[8], 'i.md'); // the band's end does not move: the ninth document in the middle
    panes.focus(panes.band()[9]); // he works in the right column
    fixture.detectChanges();
    expect(over().map((card) => [card.name, card.classes.includes('stuck')])).toEqual([['j.md', false]]);
    for (let notch = 0; notch < 2; notch++) {
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true, cancelable: true }));
    }
    fixture.detectChanges();
    // the strip moved two tabs to the right: the open card's place ran past the right edge, and it is held there
    expect(over().map((card) => [card.name, card.classes.includes('stuck'), card.left])).toEqual([
      ['j.md', true, 634 - 142], // the track's right edge, a tab's width in (no controls are measured in jsdom)
    ]);
    expect(panes.middlePath()).toBe('i.md'); // the band did not move
  });

  it('‹ › pull the band one document and are dead at the end they point to', () => {
    const [previous, next] = [...el.querySelectorAll<HTMLButtonElement>('button.turn')];
    expect(previous.getAttribute('aria-label')).toBe('Previous document');
    expect(next.getAttribute('aria-label')).toBe('Next document');
    expect(next.disabled).toBe(true); // e.md, the last, is in the middle
    expect(previous.disabled).toBe(false);
    previous.click();
    fixture.detectChanges();
    expect(panes.middlePath()).toBe('d.md');
    expect(next.disabled).toBe(false);
    panes.activate(panes.band()[0], 'a.md');
    fixture.detectChanges();
    expect(previous.disabled).toBe(true);
  });

  it('a click on a tab in view moves nothing: the band, the columns and the strip stand, the caret goes to it (D-216)', async () => {
    for (const p of ['f.md', 'g.md', 'h.md']) {
      await editor.openFile(p, undefined, { keepFocused: true });
    }
    pager.setAreaWidth(areaFor(3));
    panes.activate(panes.band()[3], 'd.md'); // c, d, e in view; the strip does not fit all eight
    fixture.detectChanges();
    el.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
    fixture.detectChanges();
    const band = [...panes.band()];
    const slots = [...pager.current().slots()];
    const left = firstLeft();
    for (const name of ['e.md', 'c.md', 'd.md']) {
      press(tab(name));
      expect(panes.band()).toEqual(band);
      expect(pager.current().slots()).toEqual(slots);
      expect(panes.middlePath()).toBe('d.md');
      expect(firstLeft()).toBe(left);
      expect(panes.focusedPane()?.active).toBe(name);
      expect(over().map((card) => card.name)).toEqual([name]);
    }
    press(tab('a.md')); // out of view: pulled into view, the caret in it
    expect(panes.middlePath()).toBe('a.md');
    expect(panes.focusedPane()?.active).toBe('a.md');
  });

  it('a click on a tab pulls it to the middle with the caret in it', () => {
    press(tab('b.md'));
    expect(panes.middlePath()).toBe('b.md');
    expect(panes.focusedId()).toBe(panes.band()[1]);
    expect(tab('b.md').classList.contains('active')).toBe(true);
  });

  it('the wheel scrolls the strip a tab a notch and changes no document; a pull lays it back', () => {
    panes.activate(panes.band()[0], 'a.md'); // the first in the middle: the rest of the band is cut at the right
    fixture.detectChanges();
    const left = (): number => parseFloat(strip().style.left) + 28; // the first tab's left edge in the bar
    const rest = left();
    expect(rest + 71).toBeCloseTo(317, 0);
    el.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
    fixture.detectChanges();
    expect(left()).toBe(rest - 144);
    expect(panes.middlePath()).toBe('a.md');
    // held to what is cut: further notches stop with the last tab at the bar's edge (no controls are measured in jsdom)
    for (let i = 0; i < 10; i++) {
      el.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
    }
    fixture.detectChanges();
    expect(left() + 5 * 144 - 2).toBe(634);
    // the active tab was carried past the left edge: it stays there, over the strip
    expect(el.querySelector('.tab.stuck')?.querySelector('.name')?.textContent).toBe('a.md');
    expect(tab('a.md').classList.contains('away')).toBe(true);
    expect(panes.middlePath()).toBe('a.md');
    // a click on the active tab lays the strip back without a pull
    press(el.querySelector<HTMLElement>('.tab.stuck')!);
    expect(left()).toBe(rest);
    expect(el.querySelector('.tab.stuck')).toBeNull();
    // and so does a pull
    el.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, bubbles: true, cancelable: true }));
    fixture.detectChanges();
    expect(left()).toBe(rest - 144);
    pager.current().turn(1);
    fixture.detectChanges();
    expect(panes.middlePath()).toBe('b.md');
    expect(left()).toBe(rest - 144); // b.md now stands in the middle at rest
    expect(tab('b.md').classList.contains('active')).toBe(true);
    expect(el.querySelector('.tab.stuck')).toBeNull();
  });

  it('the + and the slider stand at the right end; the slider shows where two readable columns fit', () => {
    const controls = el.querySelector('.controls')!;
    expect(controls.querySelector('button.new-tab')?.getAttribute('aria-label')).toBe('New note');
    expect(controls.querySelector('input.slider')).toBeNull();
    pager.setAreaWidth(areaFor(2));
    fixture.detectChanges();
    const slider = controls.querySelector<HTMLInputElement>('input.slider')!;
    expect(slider.getAttribute('aria-label')).toBe('Columns');
    expect(controls.querySelector('.count')?.textContent?.trim()).toBe('2');
  });

  it('the + opens New note on the band, the caret moved into the middle first', () => {
    const run = vi.spyOn(TestBed.inject(KeybindingService), 'run').mockImplementation(() => true as never);
    panes.focus(panes.band()[0]);
    el.querySelector<HTMLButtonElement>('button.new-tab')!.click();
    expect(panes.focusedId()).toBe(panes.activeId());
    expect(run).toHaveBeenCalledWith('note.new');
  });

  it('the tab menu divides the area, greyed with the reason where it cannot; Close others closes every other document of the area', async () => {
    pager.setAreaHeight(600);
    const items = rightMenu(tab('b.md'));
    expect(items.map((b) => b.textContent?.trim())).toEqual([
      'Close tab',
      'Divide rightNot enough room',
      'Divide down',
      'Move to upper area',
      'Move to left dock',
      'Move to right dock',
      'Move to bottom dock',
      'Pin tab',
      'Export as PDF…',
      'Close others',
      'Close all',
    ]);
    expect(items[1].disabled).toBe(true);
    items[9].click();
    await vi.waitFor(() => expect(editor.openDocs().map((d) => d.path)).toEqual(['b.md']));
    fixture.detectChanges();
    expect(el.querySelector('.ctx-menu')).toBeNull();
    expect(names()).toEqual(['b.md']);
  });

  it('Close all closes every document of the band; the empty band draws no tab and both arrows are dead', async () => {
    rightMenu(tab('c.md'))
      .find((b) => b.textContent?.trim() === 'Close all')!
      .click();
    await vi.waitFor(() => expect(editor.openDocs()).toEqual([]));
    fixture.detectChanges();
    expect(names()).toEqual([]);
    expect([...el.querySelectorAll<HTMLButtonElement>('button.turn')].every((b) => b.disabled)).toBe(true);
  });

  it('a drag along the bar moves the tab on the band at the drop; nothing moves before the release', () => {
    const tabs = [...el.querySelectorAll<HTMLElement>('.strip .tab')];
    tabs.forEach((t, i) => {
      t.getBoundingClientRect = () => ({ left: i * 100, width: 100, right: 0, top: 0, bottom: 0, height: 0 }) as DOMRect;
    });
    Object.defineProperty(document, 'elementFromPoint', { configurable: true, value: () => el });
    try {
      tabs[0].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10 }));
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 220 }));
      fixture.detectChanges();
      expect(names()).toEqual(['a.md', 'b.md', 'c.md', 'd.md', 'e.md']);
      expect(el.querySelector('.drop-line')).not.toBeNull();
      window.dispatchEvent(new MouseEvent('mouseup'));
      fixture.detectChanges();
      expect(names()).toEqual(['b.md', 'a.md', 'c.md', 'd.md', 'e.md']);
      expect(panes.middlePath()).toBe('e.md');
    } finally {
      delete (document as unknown as Record<string, unknown>)['elementFromPoint'];
    }
  });

  it('D-305: a file dropped on the bar opens as one more tab; the wash shows while it hangs over it', async () => {
    const send = (type: string, types: string[]): Event => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      const data = { types, getData: (t: string) => (t === 'application/x-drey-vault-path' ? 'dropped.md' : ''), files: [] };
      Object.defineProperty(event, 'dataTransfer', { value: data });
      el.querySelector('.strip')!.dispatchEvent(event);
      fixture.detectChanges();
      return event;
    };
    // A drag the window's drop guard does not take either: its listener stays on the window once any spec of the worker made it.
    expect(send('dragover', ['text/plain']).defaultPrevented).toBe(false);
    expect(el.classList.contains('file-drop-target')).toBe(false);
    expect(send('dragover', ['application/x-drey-vault-path']).defaultPrevented).toBe(true);
    expect(el.classList.contains('file-drop-target')).toBe(true);
    expect(send('drop', ['application/x-drey-vault-path']).defaultPrevented).toBe(true);
    expect(el.classList.contains('file-drop-target')).toBe(false);
    await vi.waitFor(() => expect(editor.activePath()).toBe('dropped.md'));
    fixture.detectChanges();
    expect(names()).toEqual(expect.arrayContaining(['a.md', 'b.md', 'c.md', 'd.md', 'e.md', 'dropped.md']));
    expect(names()).toHaveLength(6);
  });
});
