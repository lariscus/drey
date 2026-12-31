import { ComponentFixture, TestBed } from '@angular/core/testing';
import { createIconElement } from '../icons/icon';
import { KeybindingService } from '../keybindings';
import { ViewService } from '../views';
import { Rail } from './rail';
import { RAIL_ITEM_PITCH, switcherBlockHeight } from './rail-layout';
import { RailService } from './rail.service';

describe('Rail', () => {
  let fixture: ComponentFixture<Rail>;
  let rail: RailService;
  let keys: KeybindingService;

  const root = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const buttonsIn = (group: string): HTMLButtonElement[] =>
    Array.from(root().querySelectorAll<HTMLButtonElement>(`${group} [data-rail-item]`));
  const labels = (group: string): (string | null)[] => buttonsIn(group).map((b) => b.getAttribute('aria-label'));
  const menuItems = (): (string | null)[] =>
    Array.from(root().querySelectorAll<HTMLButtonElement>('.ctx-menu [data-rail-item]')).map((b) => b.getAttribute('data-rail-item'));
  /** `k` buttons of the column at the top, gaps included. */
  const column = (k: number): number => k * RAIL_ITEM_PITCH - 4;
  /** A rail whose top leaves `room` px between the plus and `n` switchers: the group's padding and its 8 px to the foot included. */
  const withRoom = (room: number, n: number): number => RAIL_ITEM_PITCH + room + switcherBlockHeight(n);
  /** A drag event as the rail's handlers read it (a plain Event carries no data transfer). */
  const drag = (type: string): Event => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: { setData: (): void => undefined, effectAllowed: 'uninitialized' } });
    return event;
  };

  it('says in the log that a rail item names an icon the app does not have', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    view('p', 'a', 'A', 'v', 'no-such-glyph');
    view('p', 'b', 'B', 'w');
    expect(warn.mock.calls.map(([line]) => line)).toEqual(['[drey] rail item "p:a": no icon "no-such-glyph" in the app\'s set, another one is shown']);
    warn.mockRestore();
  });

  const command = (pluginId: string, id: string, label: string, order: number): void => {
    rail.register(pluginId, { id, icon: 'file-text', label, order, opens: { kind: 'command', commandId: `${pluginId}.${id}` } });
  };
  const view = (pluginId: string, id: string, label: string, viewId: string, icon = 'kanban'): void => {
    rail.register(pluginId, { id, icon, label, opens: { kind: 'view', viewId } });
  };

  /** Gives the rail `px` between its top and its foot, as a window resize would, and draws it again. */
  const size = (px: number): void => {
    Object.defineProperty(root().querySelector('.body'), 'clientHeight', { configurable: true, get: () => px });
    fixture.componentInstance.remeasure();
    fixture.detectChanges();
  };

  beforeEach(async () => {
    localStorage.clear();
    // No preload: every service falls back to its no-API path.
    delete (window as { dreyApi?: unknown }).dreyApi;
    await TestBed.configureTestingModule({ imports: [Rail] }).compileComponents();
    rail = TestBed.inject(RailService);
    keys = TestBed.inject(KeybindingService);
    fixture = TestBed.createComponent(Rail);
    fixture.detectChanges();
  });

  it('draws registered actions in spec order with their label as the accessible name', () => {
    command('drawio', 'new', 'New diagram', 30);
    command('tickets', 'concept-new', 'New concept', 10);
    fixture.detectChanges();
    expect(labels('.items')).toEqual(['New concept', 'New diagram']);
    expect(root().querySelector('.items')?.getAttribute('aria-label')).toBe('Extensions');
  });

  it('runs a command item on click', () => {
    const run = vi.spyOn(keys, 'run').mockImplementation(() => undefined);
    command('drawio', 'new', 'New diagram', 30);
    fixture.detectChanges();
    buttonsIn('.items')[0].click();
    expect(run).toHaveBeenCalledWith('drawio.new');
  });

  it('the plus holds the note and what the plugins make new, which has no button of its own', () => {
    const run = vi.spyOn(keys, 'run').mockImplementation(() => undefined);
    command('sample', 'check', 'Check', 10);
    const tab = rail.register('browser', { id: 'new', icon: 'globe', label: 'Browser tab', order: 40, creates: true, opens: { kind: 'command', commandId: 'browser.new' } });
    rail.register('drawio', { id: 'new', icon: 'shapes', label: 'Diagram', order: 30, creates: true, opens: { kind: 'command', commandId: 'drawio.new' } });
    rail.hide('drawio:new');
    tab.setBadge(true);
    fixture.detectChanges();
    expect(labels('.items')).toEqual(['Check']);
    const plus = root().querySelector<HTMLButtonElement>('[data-rail-new]')!;
    expect(plus.querySelector('.dot')).not.toBeNull();

    const rows = (): HTMLButtonElement[] => [...root().querySelectorAll<HTMLButtonElement>('.ctx-menu button')];
    const pick = (row: number): void => {
      plus.click();
      fixture.detectChanges();
      rows()[row].click();
      fixture.detectChanges();
    };
    plus.click();
    fixture.detectChanges();
    expect(rows().map((row) => row.textContent?.trim())).toEqual(['Note', 'Diagram', 'Browser tab']);
    rows()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(rows()).toEqual([]);
    pick(0);
    pick(1);
    expect(run.mock.calls).toEqual([['note.new'], ['drawio.new']]);

    // The plugin switched off takes its row along.
    tab.dispose();
    plus.click();
    fixture.detectChanges();
    expect(rows().map((row) => row.textContent?.trim())).toEqual(['Note', 'Diagram']);
  });

  it('puts an item that opens a view in the group above the foot, whatever its order, and switches to the view on click', () => {
    const switchTo = vi.spyOn(TestBed.inject(ViewService), 'switchTo').mockImplementation(() => undefined);
    view('tickets', 'review', 'Review', 'tickets.review');
    command('drawio', 'new', 'New diagram', 30);
    fixture.detectChanges();
    expect(labels('.items')).toEqual(['New diagram']);
    expect(labels('.views')).toEqual(['Review']);
    expect(root().querySelector('.views')?.getAttribute('aria-label')).toBe('Views');
    // The actions, then the switchers, then the foot.
    const order = Array.from(root().querySelectorAll('.body > *, .foot')).map((el) => el.className);
    expect(order).toEqual(['items', 'spacer', 'views', 'foot']);
    buttonsIn('.views')[0].click();
    expect(switchTo).toHaveBeenCalledWith('tickets.review');
  });

  it('renders no group while no item opens a view', () => {
    command('drawio', 'new', 'New diagram', 30);
    fixture.detectChanges();
    expect(labels('.items')).toEqual(['New diagram']);
    expect(root().querySelector('.views')).toBeNull();
  });

  it('marks a switcher active while its view is the active one', () => {
    view('tickets', 'notes', 'Notes', TestBed.inject(ViewService).activeId());
    fixture.detectChanges();
    expect(buttonsIn('.views')[0].classList.contains('on')).toBe(true);
    expect(buttonsIn('.views')[0].getAttribute('aria-current')).toBe('page');
  });

  it("draws a switcher on kanban when the plugin names no glyph the host has, and keeps the one it names", () => {
    view('tickets', 'review', 'Review', 'tickets.review', '');
    view('tickets', 'board', 'Board', 'tickets.board', 'eye');
    rail.register('drawio', { id: 'new', icon: 'not-a-glyph', label: 'New diagram', opens: { kind: 'command', commandId: 'drawio.new' } });
    fixture.detectChanges();
    const [review, board] = buttonsIn('.views');
    expect(review.querySelector('path')?.getAttribute('d')).toBe(createIconElement('kanban').querySelector('path')?.getAttribute('d'));
    expect(board.querySelector('path')?.getAttribute('d')).toBe(createIconElement('eye').querySelector('path')?.getAttribute('d'));
    // An action keeps the neutral fallback.
    expect(buttonsIn('.items')[0].querySelector('path')?.getAttribute('d')).toBe(createIconElement('layers').querySelector('path')?.getAttribute('d'));
  });

  it('shows the attention dot the plugin sets, and removes the item on dispose', () => {
    const handle = rail.register('tickets', { id: 'board', icon: 'kanban', label: 'Work board', opens: { kind: 'command', commandId: 'x' } });
    handle.setBadge(true);
    fixture.detectChanges();
    expect(buttonsIn('.items')[0].querySelector('.dot')).not.toBeNull();
    handle.dispose();
    fixture.detectChanges();
    expect(buttonsIn('.items')).toHaveLength(0);
  });

  it('hides an item from its context menu; it then waits in the overflow menu', () => {
    command('drawio', 'new', 'New diagram', 30);
    fixture.detectChanges();
    buttonsIn('.items')[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    fixture.detectChanges();
    const hide = Array.from(root().querySelectorAll<HTMLButtonElement>('.ctx-menu button')).find((b) => b.textContent?.includes('Hide from rail'));
    hide?.click();
    fixture.detectChanges();
    expect(buttonsIn('.items')).toHaveLength(0);
    root().querySelector<HTMLButtonElement>('.rb.more')?.click();
    fixture.detectChanges();
    expect(menuItems()).toEqual(['drawio:new']);
    expect(JSON.parse(localStorage.getItem(RailService.KEY) ?? '{}').hidden).toEqual(['drawio:new']);
  });

  it('a hidden switcher waits in ⋯ too, and Reset rail brings it back', () => {
    view('tickets', 'review', 'Review', 'tickets.review');
    fixture.detectChanges();
    buttonsIn('.views')[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }));
    fixture.detectChanges();
    Array.from(root().querySelectorAll<HTMLButtonElement>('.ctx-menu button')).find((b) => b.textContent?.includes('Hide from rail'))?.click();
    fixture.detectChanges();
    expect(root().querySelector('.views')).toBeNull();
    root().querySelector<HTMLButtonElement>('.rb.more')?.click();
    fixture.detectChanges();
    expect(menuItems()).toEqual(['tickets:review']);
    Array.from(root().querySelectorAll<HTMLButtonElement>('.ctx-menu button')).find((b) => b.textContent?.includes('Reset rail'))?.click();
    fixture.detectChanges();
    expect(labels('.views')).toEqual(['Review']);
    expect(root().querySelector('.rb.more')).toBeNull();
  });

  it('the actions fold into ⋯ before a switcher when the rail is short; ⋯ sits right above the group', () => {
    view('tickets', 'review', 'Review', 'tickets.review');
    command('tickets', 'concept-new', 'New concept', 10);
    command('drawio', 'new', 'New diagram', 30);
    command('browser', 'new', 'New browser tab', 40);
    fixture.detectChanges();
    // Room for the switcher and ⋯ above it: no action.
    const short = withRoom(RAIL_ITEM_PITCH, 1);
    size(short);
    expect(labels('.views')).toEqual(['Review']);
    expect(labels('.items')).toEqual([]);
    const more = root().querySelector<HTMLButtonElement>('.items .rb.more');
    expect(more).not.toBeNull();
    expect(more?.nextElementSibling).toBeNull(); // the last of the column, right above the group
    more?.click();
    fixture.detectChanges();
    expect(menuItems()).toEqual(['tickets:concept-new', 'drawio:new', 'browser:new']);
    // One slot more: the first action is back, the other two stay in ⋯.
    size(short + RAIL_ITEM_PITCH);
    expect(labels('.items')).toEqual(['New concept']);
    expect(root().querySelector('.items .rb.more')).not.toBeNull();
  });

  it('a tall rail shows every action and no ⋯', () => {
    view('tickets', 'review', 'Review', 'tickets.review');
    command('tickets', 'concept-new', 'New concept', 10);
    size(withRoom(column(1), 1));
    expect(labels('.items')).toEqual(['New concept']);
    expect(root().querySelector('.rb.more')).toBeNull();
  });

  it('folds the last switchers when the group alone does not fit; ⋯ is the last to go', () => {
    view('tickets', 'review', 'Review', 'tickets.review');
    view('drawio', 'board', 'Board', 'drawio.board');
    command('drawio', 'new', 'New diagram', 30);
    fixture.detectChanges();
    size(withRoom(RAIL_ITEM_PITCH, 2));
    expect(labels('.views')).toEqual(['Review', 'Board']);
    expect(labels('.items')).toEqual(['New diagram']);
    expect(root().querySelector('.rb.more')).toBeNull();
    // Both switchers would fit above the folded action, but not ⋯ with them: the second waits in it.
    size(withRoom(31, 2));
    expect(labels('.views')).toEqual(['Review']);
    root().querySelector<HTMLButtonElement>('.rb.more')?.click();
    fixture.detectChanges();
    expect(menuItems()).toEqual(['drawio:new', 'drawio:board']);
    // Nothing else fits: ⋯ alone, both switchers in its menu.
    size(RAIL_ITEM_PITCH + 31);
    expect(root().querySelector('.views')).toBeNull();
    expect(labels('.items')).toEqual([]);
    expect(root().querySelector('.items .rb.more')).not.toBeNull();
  });

  it("a dropped item stays in its group: an action dropped on a switcher goes to the end of the actions", () => {
    command('tickets', 'concept-new', 'New concept', 10);
    command('drawio', 'new', 'New diagram', 30);
    view('tickets', 'review', 'Review', 'tickets.review');
    fixture.detectChanges();
    const [concept, diagram] = buttonsIn('.items');
    concept.dispatchEvent(drag('dragstart'));
    const target = buttonsIn('.views')[0];
    target.dispatchEvent(drag('dragover'));
    expect(target.dispatchEvent(drag('drop'))).toBe(false); // the drop is handled, not left to the browser
    fixture.detectChanges();
    expect(labels('.items')).toEqual(['New diagram', 'New concept']);
    expect(labels('.views')).toEqual(['Review']);
    expect(diagram.getAttribute('data-rail-item')).toBe('drawio:new');
  });

  it('keeps Help and Settings at the foot', () => {
    expect(root().querySelector('[data-rail-foot="help"]')).not.toBeNull();
    expect(root().querySelector('[data-rail-foot="settings"]')).not.toBeNull();
  });
});
