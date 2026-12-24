import { TestBed } from '@angular/core/testing';
import { App } from './app';
import { DockService, WidgetRegistryService } from './dock';
import { EditorPrefsService } from './editor/editor-prefs.service';
import { KeybindingService } from './keybindings';
import { ZenService } from './services/zen.service';

describe('App', () => {
  afterEach(() => {
    localStorage.removeItem('drey.editor');
    // Review of req-943: a dock a test folded or narrowed must not start the next one folded.
    localStorage.removeItem('drey.dock');
  });
  beforeEach(async () => {
    // jsdom (the test environment) has no window.dreyApi -- same as
    // opening the page in a plain browser tab outside Electron.
    delete (window as { dreyApi?: unknown }).dreyApi;

    await TestBed.configureTestingModule({
      imports: [App],
    }).compileComponents();
    // Since req-832 the right dock holds no core panel: every resident of the frame's right list is a plugin
    // panel (ADR-0044), so a stand-in for Outline gives it one, as the plugins do in the app.
    TestBed.inject(WidgetRegistryService).registerPluginWidget({
      id: 'outline',
      title: 'Outline',
      defaultDock: 'right',
      defaultOpen: false,
      defaultFlex: 300,
      order: 15,
      mount: () => () => undefined,
    });
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('shows a warning when window.dreyApi is unavailable', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('.ipc-warning')?.textContent).toContain(
      'Not running inside Electron',
    );
  });

  it('renders the titlebar and the docks that have panels', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('app-titlebar')).toBeTruthy();
    // The bottom dock has had no default resident since the entry panel was
    // removed (milestone 43); the shell renders the left dock and the right
    // one, which holds the Outline stand-in.
    expect(compiled.querySelectorAll('app-dock').length).toBe(2);
    expect(compiled.querySelector('app-status-bar')).toBeTruthy();
  });

  it('what a left workspace holds back is the content alone: the title bar and the dialogs stay usable', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    const held = compiled.querySelectorAll('[data-typing-area]');
    expect(held).toHaveLength(1);
    expect(held[0]!.querySelector('main')).not.toBeNull();
    expect(held[0]!.querySelector('app-dock')).not.toBeNull();
    for (const free of ['app-titlebar', 'app-exit-confirm-dialog', 'app-confirm-dialog', 'app-confirmation-dialog']) {
      expect(compiled.querySelector(free)!.closest('[data-typing-area]'), free).toBeNull();
    }
  });

  it('zen mode removes the chrome and restores it unchanged on exit', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    const zen = TestBed.inject(ZenService);

    const docks = [...compiled.querySelectorAll('app-dock')];

    zen.toggle();
    fixture.detectChanges();
    expect(compiled.querySelector('app-titlebar')).toBeNull();
    // Hidden, never taken down: a panel that went would take its running shells along.
    expect([...compiled.querySelectorAll('app-dock')]).toEqual(docks);
    expect(docks.every((dock) => dock.classList.contains('folded'))).toBe(true);
    expect(compiled.querySelector('app-status-bar')).toBeNull();

    // Leaving zen restores the same shell -- zen is a render gate, not a
    // layout change: the left dock is populated again, not folded.
    zen.toggle();
    fixture.detectChanges();
    expect(compiled.querySelector('app-titlebar')).toBeTruthy();
    expect([...compiled.querySelectorAll('app-dock')]).toEqual(docks);
    expect(docks[0].classList.contains('folded')).toBe(false);
    expect(compiled.querySelector('app-status-bar')).toBeTruthy();
  });

  it('a dock the window folded is hidden, its toggle in the title bar says why, and one click opens it (req-742)', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    const dock = TestBed.inject(DockService);
    const right = compiled.querySelector('app-dock[side="right"]')!;
    const toggle = compiled.querySelector<HTMLElement>('app-titlebar [data-dock-toggle="right"]')!;
    expect(right.classList.contains('folded')).toBe(false);
    expect(toggle.classList.contains('on')).toBe(true);
    expect(toggle.getAttribute('title')).toBe('Hide right dock');

    // Narrowed from the left to 1100 px: the right dock folds by itself and stays mounted.
    dock.setResizeSide('left');
    dock.setLayoutSize({ width: 1100 - 44, height: 730 });
    fixture.detectChanges();
    expect(right.classList.contains('folded')).toBe(true);
    expect(compiled.querySelector('app-dock[side="right"] app-panel-frame')).not.toBeNull();
    expect(toggle.classList.contains('on')).toBe(false);
    expect(toggle.getAttribute('title')).toBe('Show right dock — folded because the window is too narrow for it');
    expect(toggle.getAttribute('aria-label')).toBe('Show right dock'); // the action alone

    toggle.click();
    fixture.detectChanges();
    expect(right.classList.contains('folded')).toBe(false);
    expect(toggle.getAttribute('title')).toBe('Hide right dock');
  });

  it("hiding the bottom dock's only panel takes it off the screen and keeps it mounted, showing it brings it back (D-184)", async () => {
    let unmounts = 0;
    TestBed.inject(WidgetRegistryService).registerPluginWidget({
      id: 'shell',
      title: 'Shell',
      defaultDock: 'bottom',
      defaultOpen: true,
      defaultFlex: 100,
      mount: () => () => {
        unmounts += 1;
      },
    });
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    const dock = TestBed.inject(DockService);
    const bottom = (): Element | null => compiled.querySelector('app-dock[side="bottom"]');
    const panel = (): Element | null => compiled.querySelector('app-dock[side="bottom"] app-panel-frame');
    expect(dock.bottomIds()).toEqual(['shell']);
    // D-185: the panel arrived in the empty bottom dock of a view of the frame and waits there, folded and mounted.
    expect(bottom()!.classList.contains('folded')).toBe(true);
    expect(panel()).not.toBeNull();
    expect(compiled.querySelector('.divider-y')).toBeNull();
    expect(unmounts).toBe(0);

    // The owner opens the dock: drawn, with its divider.
    dock.toggleBottom();
    fixture.detectChanges();
    expect(bottom()!.classList.contains('folded')).toBe(false);
    expect(compiled.querySelector('.divider-y')).not.toBeNull();

    dock.toggle('shell');
    fixture.detectChanges();
    expect(bottom()!.classList.contains('folded')).toBe(true);
    expect(compiled.querySelector('.divider-y')).toBeNull();
    expect(panel()).not.toBeNull();
    expect(unmounts).toBe(0);

    dock.toggle('shell');
    fixture.detectChanges();
    expect(bottom()!.classList.contains('folded')).toBe(false);
    expect(unmounts).toBe(0);
  });

  it('Ctrl+F1 pins or releases the formatting strip: the chord of the keyboard command (req-728)', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const keys = TestBed.inject(KeybindingService);
    const prefs = TestBed.inject(EditorPrefsService);
    expect(prefs.toolbar()).toBe(false);
    expect(keys.chordFor('editor.toggleFormattingToolbar')).toBe('Mod+F1');
    expect(keys.hint('editor.toggleFormattingToolbar')).toBe('Ctrl F1');

    const press = (chords: KeyboardEventInit): void => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F1', cancelable: true, ...chords }));
    };
    press({ ctrlKey: true });
    expect(prefs.toolbar()).toBe(true);
    press({ ctrlKey: true });
    expect(prefs.toolbar()).toBe(false);
    // F1 alone is Help's, and the chord with Shift is no command's.
    press({ ctrlKey: true, shiftKey: true });
    press({});
    expect(prefs.toolbar()).toBe(false);
  });
});
