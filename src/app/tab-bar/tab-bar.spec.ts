import { ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { TabBar } from './tab-bar';
import { EditorService } from '../services/editor.service';
import { PaneService } from '../panes';
import { KeybindingService } from '../keybindings';
import { ViewService } from '../views';
import { DreyApi } from '../../../shared/ipc-api';

describe('TabBar', () => {
  let fixture: ComponentFixture<TabBar>;
  let editor: EditorService;
  let panes: PaneService;

  beforeEach(async () => {
    localStorage.clear(); // saved views would outlive the test that made them
    const fakeApi: Partial<DreyApi> = {
      readVaultFile: (p: string) => Promise.resolve({ content: `body of ${p}`, modifiedMs: 1 }),
      writeVaultFile: () => Promise.resolve(2),
    };
    window.dreyApi = fakeApi as DreyApi;

    await TestBed.configureTestingModule({ imports: [TabBar] }).compileComponents();
    editor = TestBed.inject(EditorService);
    panes = TestBed.inject(PaneService);
    await editor.openFile('a.md');
    // req-763: a band entry holds one document and draws no strip, so the strip is tested on a docked
    // editor, which keeps its tabs: p1 goes to the bottom dock and b.md opens beside a.md there.
    panes.detachToDock('p1', 'bottom');
    // keepFocused: the strip needs both tabs; openFile's default would
    // replace the clean focused one (the behaviour its own specs cover).
    await editor.openFile('b.md', undefined, { keepFocused: true });

    fixture = TestBed.createComponent(TabBar);
    fixture.componentRef.setInput('paneId', 'p1'); // the docked pane both docs land in
    fixture.detectChanges();
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    // Belt-and-braces: clear any drag chrome a test left mounted on <body>.
    document.querySelectorAll('.drag-overlay, .tab-drag-ghost').forEach((el) => el.remove());
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
  });

  /** A real left-button press (mousedown + mouseup) on `el`, below the drag threshold. */
  function press(el: HTMLElement): void {
    el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 5, clientY: 0 }));
    window.dispatchEvent(new MouseEvent('mouseup'));
  }

  it('shows one tab per open document, highlighting the active one', () => {
    const tabs = (fixture.nativeElement as HTMLElement).querySelectorAll('.tab');
    expect(Array.from(tabs).map((t) => t.querySelector('.name')?.textContent)).toEqual([
      'a.md',
      'b.md',
    ]);
    expect(tabs[1].classList.contains('active')).toBe(true);
  });

  it('marks a dirty buffer with a dot in the close slot, and a clean tab with none (req-399)', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelectorAll('.tab .dirty').length).toBe(0);
    editor.updateBuffer('b.md', 'changed');
    fixture.detectChanges();
    const tabs = compiled.querySelectorAll('.tab');
    expect(tabs[0].querySelector('.dirty')).toBeNull();
    const slot = tabs[1].querySelector('.slot');
    expect(slot?.classList.contains('is-dirty')).toBe(true);
    expect(slot?.querySelector('.dirty')?.getAttribute('aria-label')).toBe('Unsaved changes');
    expect(slot?.querySelector('.close')?.getAttribute('aria-label')).toBe('Close b.md: unsaved changes');
  });

  it('activates a tab on a plain press and closes one via its X', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    press(compiled.querySelectorAll('.tab')[0] as HTMLElement);
    fixture.detectChanges();
    expect(editor.openPath()).toBe('a.md');

    (compiled.querySelectorAll('.tab .close')[1] as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(editor.openDocs().map((d) => d.path)).toEqual(['a.md']);
  });

  it('defers a tab reorder to the drop: nothing moves until mouseup', async () => {
    await editor.openFile('c.md', undefined, { keepFocused: true });
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    const tabs = Array.from(compiled.querySelectorAll<HTMLElement>('.tab'));
    expect(tabs.length).toBe(3); // a.md, b.md, c.md

    // jsdom lays out nothing -- stub each tab's rect (and `elementFromPoint`,
    // which the TabDragService hit-test calls) so the midpoint math has real
    // numbers.
    const rects = [
      { left: 0, width: 100 },
      { left: 100, width: 100 },
      { left: 200, width: 100 },
    ];
    tabs.forEach((el, i) => {
      el.getBoundingClientRect = () =>
        ({ left: rects[i].left, width: rects[i].width, right: 0, top: 0, bottom: 0, height: 0 }) as DOMRect;
    });
    const host = fixture.nativeElement as HTMLElement; // the tab strip (data-tabstrip-pane="p1")
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      value: () => host,
    });

    try {
      tabs[0].dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10 }));
      fixture.detectChanges();
      expect(panes.pane('p1')!.tabs).toEqual(['a.md', 'b.md', 'c.md']); // not yet promoted

      // Past the threshold and past every tab's midpoint: the drop *would*
      // land at the end -- a drop-line shows there, but the list is unchanged.
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 280 }));
      fixture.detectChanges();
      expect(panes.pane('p1')!.tabs).toEqual(['a.md', 'b.md', 'c.md']); // deferred
      expect(compiled.querySelector('.tab.dragging')).not.toBeNull();
      expect(compiled.querySelector('.drop-line')).not.toBeNull();
      expect(document.querySelector('.tab-drag-ghost')?.textContent).toContain('a.md');
      expect(document.querySelector('.drag-overlay')).not.toBeNull();

      // The move commits once, on release.
      window.dispatchEvent(new MouseEvent('mouseup'));
      fixture.detectChanges();
      expect(panes.pane('p1')!.tabs).toEqual(['b.md', 'c.md', 'a.md']);
      expect(compiled.querySelector('.tab.dragging')).toBeNull();
      expect(compiled.querySelector('.drop-line')).toBeNull();
      expect(document.querySelector('.drag-overlay')).toBeNull();
    } finally {
      delete (document as unknown as Record<string, unknown>)['elementFromPoint'];
    }
  });

  it('"Pin tab" pins the right-clicked tab, shows the pin and flips to "Unpin tab"', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const openMenu = (): void => {
      compiled
        .querySelectorAll('.tab')[0]
        .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 20, clientY: 20 }));
      fixture.detectChanges();
    };

    const pinRow = (): HTMLButtonElement =>
      [...compiled.querySelectorAll<HTMLButtonElement>('.ctx-menu button')].find((b) => /Pin tab|Unpin tab/.test(b.textContent ?? ''))!;
    openMenu();
    pinRow().click();
    fixture.detectChanges();
    expect(editor.docFor('a.md')?.pinned).toBe(true);
    expect(compiled.querySelectorAll('.tab')[0].querySelector('.pin')).not.toBeNull();
    expect(compiled.querySelectorAll('.tab')[1].querySelector('.pin')).toBeNull();

    openMenu();
    expect(pinRow().textContent?.trim()).toBe('Unpin tab');
  });

  it('the pin glyph is a button: a click unpins, neither activating the tab nor starting a drag (req-496)', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    editor.togglePin('a.md');
    fixture.detectChanges();
    const tabs = (): NodeListOf<Element> => compiled.querySelectorAll('.tab');
    const pin = tabs()[0].querySelector<HTMLButtonElement>('button.pin');
    expect(pin?.getAttribute('aria-label')).toBe('Unpin tab');
    expect(pin?.title).toBe('Unpin tab');
    panes.activate('p1', 'b.md');
    fixture.detectChanges();
    pin!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 5, clientY: 0 }));
    window.dispatchEvent(new MouseEvent('mouseup'));
    pin!.click();
    fixture.detectChanges();
    expect(editor.docFor('a.md')?.pinned).toBe(false);
    expect(panes.pane('p1')?.active).toBe('b.md');
    expect(tabs()[0].querySelector('.pin')).toBeNull();
    expect(document.querySelector('.tab-drag-ghost')).toBeNull();
  });

  describe('the + after the last tab (req-626)', () => {
    /** The New note command as `App` registers it. */
    function registerNewNote(): void {
      TestBed.inject(KeybindingService).register({
        id: 'note.new',
        label: 'New note',
        keybinding: 'Mod+N',
        run: () => editor.newUntitled(),
      });
    }

    function plus(): HTMLButtonElement {
      return (fixture.nativeElement as HTMLElement).querySelector('button.new-tab') as HTMLButtonElement;
    }

    it('is an icon button after the strip, labelled from the catalog with the chord in its title', () => {
      registerNewNote();
      fixture.detectChanges();
      const button = plus();
      expect(button.classList.contains('icon-btn')).toBe(true);
      expect(button.previousElementSibling?.tagName.toLowerCase()).toBe('app-scroll-strip');
      expect(button.getAttribute('aria-label')).toBe('New note');
      const hint = TestBed.inject(KeybindingService).hint('note.new');
      expect(hint).not.toBe('');
      expect(button.title).toBe(`New note (${hint})`);
    });

    it('runs the New note command: an untitled tab opens in this pane, beside the others', () => {
      registerNewNote();
      plus().click();
      fixture.detectChanges();
      expect(panes.pane('p1')!.tabs).toEqual(['a.md', 'b.md', 'untitled.md']);
      expect(editor.openPath()).toBe('untitled.md');
    });

    it('lands the new tab in its own pane even when another pane has focus', () => {
      registerNewNote();
      const other = panes.band()[0]; // the band's entry has the caret
      panes.focus(other);
      expect(panes.focusedId()).toBe(other);
      plus().click();
      expect(panes.pane('p1')!.tabs).toContain('untitled.md');
      expect(panes.focusedId()).toBe('p1');
    });
  });

  it('draws the views inline and "Go to the Work view" when other views exist (board 7i)', () => {
    const views = TestBed.inject(ViewService);
    const second = views.saveCurrentAs('Work'); // a.md and b.md now show in both views
    views.switchTo('notes');
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;
    compiled
      .querySelectorAll('.tab')[0]
      .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 20, clientY: 20 }));
    fixture.detectChanges();

    // No flyout (D-39 goes with it): the head, the views, then Go to and Close tab.
    expect(compiled.querySelector('.ctx-label')?.textContent).toContain('Show this tab in');
    expect(compiled.querySelector('.ctx-sub')).toBeNull();
    const names = [...compiled.querySelectorAll('.ctx-menu > button.ctx-view .ctx-grow')].map((b) => b.textContent?.trim());
    expect(names).toEqual(['Notes', 'Work']);
    const rows = [...compiled.querySelectorAll<HTMLButtonElement>('.ctx-menu > button:not(.ctx-view)')];
    expect(rows[0]?.textContent).toContain('Go to the Work view');
    expect(rows[1]?.textContent).toContain('Close tab');

    rows[0]!.click();
    expect(views.activeId()).toBe(second);
  });

  it('offers Go to for a view that does not show the tab: it switches and adds nothing (board 7i)', () => {
    const views = TestBed.inject(ViewService);
    const second = views.saveCurrentAs('Work');
    const compiled = fixture.nativeElement as HTMLElement;
    views.switchTo('notes');
    fixture.detectChanges();
    compiled
      .querySelectorAll('.tab')[0]
      .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 20, clientY: 20 }));
    fixture.detectChanges();
    const tabPath = panes.pane(panes.focusedId())!.tabs[0]!;
    views.toggleTabIn(tabPath, second);
    fixture.detectChanges();
    expect(views.viewsOfTab(tabPath)).not.toContain(second);
    const row = [...compiled.querySelectorAll<HTMLButtonElement>('.ctx-menu > button')].find((button) => button.textContent?.includes('Go to the Work view'));
    expect(row).toBeDefined();
    row!.click();
    expect(views.activeId()).toBe(second);
    expect(views.viewsOfTab(tabPath)).not.toContain(second);
  });

  it('closes the tab from the menu', () => {
    const compiled = fixture.nativeElement as HTMLElement;
    const closeTab = vi.spyOn(TestBed.inject(EditorService), 'closeTab').mockResolvedValue(undefined as never);
    const views = TestBed.inject(ViewService);
    views.saveCurrentAs('Work');
    views.switchTo('notes');
    fixture.detectChanges();
    compiled
      .querySelectorAll('.tab')[0]
      .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 20, clientY: 20 }));
    fixture.detectChanges();
    const row = [...compiled.querySelectorAll<HTMLButtonElement>('.ctx-menu > button')].find((button) => button.textContent?.includes('Close tab'));
    row!.click();
    expect(closeTab).toHaveBeenCalledTimes(1);
  });
});
