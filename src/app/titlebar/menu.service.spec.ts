import { TestBed } from '@angular/core/testing';
import { DockService, WidgetRegistryService } from '../dock';
import { KeybindingService } from '../keybindings';
import { MenuService, type MenuItem } from './menu.service';

/** D-184: a panel's row in the View menu says what is on screen, and a click changes it. */
describe('MenuService View menu panel rows (D-184)', () => {
  let menu: MenuService;
  let dock: DockService;

  beforeEach(() => {
    localStorage.clear();
    // No preload: every service falls back to its no-API path.
    delete (window as { dreyApi?: unknown }).dreyApi;
    TestBed.configureTestingModule({});
    TestBed.inject(WidgetRegistryService).registerPluginWidget({
      id: 'terminal',
      title: 'Terminal',
      defaultDock: 'bottom',
      defaultOpen: true,
      defaultFlex: 100,
      mount: () => () => undefined,
    });
    dock = TestBed.inject(DockService);
    menu = TestBed.inject(MenuService);
    TestBed.tick();
    // The panel arrived in the empty bottom dock of a view of the frame and waits there folded (D-185): as the
    // owner finds it. These rows start from the dock he opened.
    dock.toggleBottom();
  });

  function row(label: string): MenuItem {
    const view = menu.menus().find((m) => m.id === 'view')!;
    const found = view.rows.find((r): r is MenuItem => r.kind === 'item' && r.label === label);
    if (found === undefined) {
      throw new Error(`no View row "${label}"`);
    }
    return found;
  }

  it('unchecking the only panel of the bottom dock takes it off the screen, checking it brings it back', () => {
    expect(dock.bottomIds()).toEqual(['terminal']);
    expect(row('Terminal').checked!()).toBe(true);

    row('Terminal').run!();
    expect(row('Terminal').checked!()).toBe(false);
    expect(dock.shown('terminal')).toBe(false);
    expect(dock.bottomOpen()).toBe(false);

    row('Terminal').run!();
    expect(row('Terminal').checked!()).toBe(true);
    expect(dock.shown('terminal')).toBe(true);
  });

  it('a row is unchecked while its dock is folded, and a click shows the panel', () => {
    expect(row('Files').checked!()).toBe(true);
    dock.toggleSide('left');
    expect(row('Files').checked!()).toBe(false);
    row('Files').run!();
    expect(row('Files').checked!()).toBe(true);
    expect(dock.sideFolded('left')).toBe(false);
  });

  it('the row follows the title bar button of the bottom dock', () => {
    dock.toggleBottom();
    expect(row('Terminal').checked!()).toBe(false);
    dock.toggleBottom();
    expect(row('Terminal').checked!()).toBe(true);
  });
});

describe('MenuService, the search over all notes', () => {
  it('has its row only while a plugin brings the command', () => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    const menu = TestBed.inject(MenuService);
    const has = (): boolean => menu.menus().some((m) => m.rows.some((r) => r.kind === 'item' && r.label === 'Search all notes'));
    expect(has()).toBe(false);
    const keys = TestBed.inject(KeybindingService);
    const find = { id: 'search.open', label: 'Find', run: () => undefined };
    keys.register(find);
    expect(has()).toBe(true);
    keys.unregister(find);
    expect(has()).toBe(false);
  });
});

/** D-185: in a view of the frame the bottom dock waits folded; the row is a second door into it. */
describe('MenuService View menu panel rows (D-185)', () => {
  it('the Terminal arrives folded in Notes -- its row unchecked -- and checking it opens the dock and the panel', () => {
    localStorage.clear();
    TestBed.configureTestingModule({});
    TestBed.inject(WidgetRegistryService).registerPluginWidget({
      id: 'terminal',
      title: 'Terminal',
      defaultDock: 'bottom',
      defaultOpen: true,
      defaultFlex: 100,
      mount: () => () => undefined,
    });
    const dock = TestBed.inject(DockService);
    const menu = TestBed.inject(MenuService);
    TestBed.tick();

    const row = menu.menus().find((m) => m.id === 'view')!.rows.find((r): r is MenuItem => r.kind === 'item' && r.label === 'Terminal')!;
    expect(dock.shown('terminal')).toBe(false);
    expect(row.checked!()).toBe(false);

    row.run!();
    expect(dock.shown('terminal')).toBe(true);
    expect(row.checked!()).toBe(true);
  });
});
