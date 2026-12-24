import { TestBed } from '@angular/core/testing';
import type { ViewPresetLayout } from '../../../shared/plugin-api/renderer';
import { DockService } from './dock.service';
import { FRAME_REVISION } from './frame-migration';
import { WidgetRegistryService } from './widget-registry.service';
import { presetDescription } from './preset-description';

/**
 * D-185: a view of the frame has no bottom band. The Terminal is the bottom dock's only panel once its plugin is
 * switched on, and such a panel is never closed (board 7e) -- it was drawn open in Notes, Work and Agents, and
 * its first sight started its shells, although the plugin is off until the owner switches it on. Now a panel that
 * arrives there waits folded, and nothing of it is on screen until he opens the dock; a view of his own is as it
 * was, and a layout that says itself which docks are folded (`folded`) is taken at its word.
 */

/**
 * The Terminal panel as its plugin registers it (`plugins/terminal/renderer/index.ts`): the bottom dock, open by
 * its own default. Returns what switches the plugin off again.
 */
function registerTerminal(): () => void {
  const off = TestBed.inject(WidgetRegistryService).registerPluginWidget({
    id: 'terminal',
    title: 'Terminal',
    defaultDock: 'bottom',
    defaultOpen: true,
    defaultFlex: 100,
    mount: () => () => undefined,
  });
  TestBed.tick();
  return () => {
    off();
    TestBed.tick();
  };
}

/** A plugin's view on the frame, `open` open, no bottom band. */
function framePreset(open: readonly string[]): ViewPresetLayout {
  return { frame: true, bottom: [], open, folded: [] };
}

/** What is on screen of the bottom dock: whether the dock is drawn with a panel, and whether the Terminal is on screen. */
function band(dock: DockService): { drawn: boolean; terminal: boolean } {
  return { drawn: dock.bottomOpen(), terminal: dock.shown('terminal') };
}

const FOLDED = { drawn: false, terminal: false };
const OPEN = { drawn: true, terminal: true };

/** A stored layout with no bottom dock: what every view had before the Terminal plugin was switched on. */
const NO_BAND = { dock: { left: ['calendar', 'files'], right: ['outline'] }, open: { outline: true }, leftW: 320, rightW: 360 };

/** The same as a view saved (*Save view*) and *Revert view* hands back: an empty bottom dock, nothing folded. */
const SAVED_NO_BAND = { ...NO_BAND, dock: { ...NO_BAND.dock, bottom: [] }, flexes: {}, collapsed: {}, bottomH: 280, foldedSides: [] };

describe('a view of the frame has no bottom band (D-185)', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('drey.views.framed', '["acme.work","acme.people"]');
    TestBed.configureTestingModule({});
  });

  /** A second start: a fresh service over what the first one stored. The plugins register again a moment after the layout was read. */
  function restart(): DockService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const dock = TestBed.inject(DockService);
    registerTerminal();
    return dock;
  }

  function stored(views: Record<string, unknown>, active = 'notes'): void {
    localStorage.setItem('drey.dock', JSON.stringify({ active, frame: FRAME_REVISION, views }));
  }

  it('a fresh install: nothing is stored while the plugin is off; switched on later, the Terminal takes its place in the bottom dock and waits there, folded', () => {
    const dock = TestBed.inject(DockService);
    expect(dock.hasBottom()).toBe(false);
    expect(dock.layout().foldedSides).toEqual([]);

    registerTerminal();

    expect(dock.bottomIds()).toEqual(['terminal']);
    expect(band(dock)).toEqual(FOLDED);
    expect(dock.sideFolded('bottom')).toBe(true);
    // The only panel of the bottom dock is never closed (board 7e): the fold is the dock's, as it is since D-184.
    expect(dock.soloBottom('terminal')).toBe(true);
    expect(dock.closed('terminal')).toBe(false);
  });

  it("a plugin's view on the frame that folds nothing (`folded: []`) opens with the dock standing, each on its first showing, and Notes is folded when he returns", () => {
    const dock = TestBed.inject(DockService);
    registerTerminal();
    dock.layOut('acme.work', presetDescription(framePreset(['orders', 'assistant'])));
    dock.switchView('acme.work');
    expect(band(dock)).toEqual(OPEN);
    dock.layOut('acme.people', presetDescription(framePreset(['people', 'assistant'])));
    dock.switchView('acme.people');
    expect(band(dock)).toEqual(OPEN);
    dock.switchView('notes');
    expect(band(dock)).toEqual(FOLDED);
  });

  it('a view on the frame that does not say what is folded has no bottom band, as Notes', () => {
    const dock = TestBed.inject(DockService);
    registerTerminal();
    dock.layOut('acme.work', presetDescription({ frame: true, bottom: [], open: ['orders'] }));
    dock.switchView('acme.work');
    expect(band(dock)).toEqual(FOLDED);
  });

  it('the title bar button, the View row and New terminal open the dock, and from then on the fold is his, per view, and survives a restart', () => {
    let dock = TestBed.inject(DockService);
    registerTerminal();

    dock.toggleBottom();
    expect(band(dock)).toEqual(OPEN);
    dock.toggleBottom();
    expect(band(dock)).toEqual(FOLDED);

    dock.toggle('terminal');
    expect(band(dock)).toEqual(OPEN);
    dock.toggle('terminal');
    expect(band(dock)).toEqual(FOLDED);

    dock.openAndExpand('terminal');
    expect(band(dock)).toEqual(OPEN);

    // His fold belongs to the view: Work stays open while Notes stays as he left it.
    dock.toggleBottom();
    dock.layOut('acme.work', presetDescription(framePreset(['orders', 'assistant'])));
    dock.switchView('acme.work');
    expect(band(dock)).toEqual(OPEN);

    dock = restart();
    expect(dock.activeViewId()).toBe('acme.work');
    expect(band(dock)).toEqual(OPEN);
    dock.switchView('notes');
    expect(band(dock)).toEqual(FOLDED);
  });

  it('*Reset layout* returns Notes to no bottom band, and a view that folds nothing to a standing one', () => {
    const dock = TestBed.inject(DockService);
    registerTerminal();
    dock.toggleBottom();
    const preset = framePreset(['orders', 'assistant']);
    dock.layOut('acme.work', presetDescription(preset));
    dock.switchView('acme.work');
    dock.toggleBottom();
    expect(band(dock)).toEqual(FOLDED);

    dock.reset(preset);
    expect(band(dock)).toEqual(OPEN);
    dock.switchView('notes');
    dock.reset();
    expect(band(dock)).toEqual(FOLDED);
  });

  it('a stored layout of a view of the frame that never had the Terminal gets it folded: at a start, on a switch to a parked view, and on *Revert view*', () => {
    stored({ notes: NO_BAND, 'acme.work': NO_BAND }, 'acme.work');
    const dock = TestBed.inject(DockService);
    expect(dock.activeViewId()).toBe('acme.work');

    // At a start the layout is read before the plugins register.
    registerTerminal();
    expect(band(dock)).toEqual(FOLDED);

    dock.switchView('notes');
    expect(band(dock)).toEqual(FOLDED);

    dock.toggleBottom();
    expect(band(dock)).toEqual(OPEN);
    dock.applyLayout(SAVED_NO_BAND);
    expect(band(dock)).toEqual(FOLDED);
  });

  it('a view of his own is as it was: there the Terminal arrives open, from a stored layout and from a plugin switched on while the view is active', () => {
    stored({ notes: NO_BAND, 'view-abc-1': NO_BAND });
    const dock = TestBed.inject(DockService);
    registerTerminal();
    dock.switchView('view-abc-1');
    expect(dock.activeViewId()).toBe('view-abc-1');
    expect(band(dock)).toEqual(OPEN);

    // A plugin switched on while a view of his own is showing.
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const second = TestBed.inject(DockService);
    second.switchView('view-abc-1');
    expect(second.hasBottom()).toBe(false);
    registerTerminal();
    expect(band(second)).toEqual(OPEN);
  });

  it('a preset of another plugin is not on the frame: there the Terminal arrives open too', () => {
    const dock = TestBed.inject(DockService);
    registerTerminal();
    dock.layOut('acme.review', presetDescription({ left: ['calendar'], right: ['outline'], bottom: [], open: ['calendar'] }));
    dock.switchView('acme.review');
    expect(dock.bottomIds()).toEqual(['terminal']);
    expect(band(dock)).toEqual(OPEN);
  });

  it('a band he made himself is no arrival: a panel that comes to a bottom dock he gave a panel stays as he has it', () => {
    const dock = TestBed.inject(DockService);
    // The Calendar alone in the bottom dock, moved there by hand: the dock is his and open.
    dock.move('calendar', 'bottom', 0);
    expect(dock.bottomOpen()).toBe(true);

    registerTerminal();

    expect(dock.bottomIds()).toEqual(['calendar', 'terminal']);
    expect(dock.sideFolded('bottom')).toBe(false);
    expect(band(dock)).toEqual(OPEN);
  });

  it('disabled in Settings and enabled again: it comes back folded where the bottom dock holds nothing, and as he left it where he keeps a band', () => {
    const dock = TestBed.inject(DockService);
    registerTerminal();
    dock.toggleBottom();
    expect(band(dock)).toEqual(OPEN);
    dock.reconcileEnabled(new Set(['terminal']));
    expect(dock.hasBottom()).toBe(false);
    expect(dock.sideFolded('bottom')).toBe(false);
    dock.reconcileEnabled(new Set());
    expect(band(dock)).toEqual(FOLDED);

    // His band: the Calendar under the editor, the dock open. The Terminal leaves it and comes back to it, open.
    dock.toggleBottom();
    dock.move('calendar', 'bottom', 0);
    dock.reconcileEnabled(new Set(['terminal']));
    expect(dock.bottomIds()).toEqual(['calendar']);
    dock.reconcileEnabled(new Set());
    expect(dock.sideFolded('bottom')).toBe(false);
    expect(band(dock)).toEqual(OPEN);
  });

  it('the plugin switched off in Settings and on again: the panel comes back to the view of the frame folded, as a panel that arrives does', () => {
    const dock = TestBed.inject(DockService);
    const switchOff = registerTerminal();
    dock.toggleBottom();
    expect(band(dock)).toEqual(OPEN);

    switchOff();
    expect(dock.hasBottom()).toBe(false);

    registerTerminal();
    expect(dock.bottomIds()).toEqual(['terminal']);
    expect(band(dock)).toEqual(FOLDED);
  });

  it('a panel the owner moved into a side dock returns there at a start and folds nothing', () => {
    stored({
      notes: { dock: { left: ['calendar', 'files', 'terminal'], right: ['outline'], bottom: [] }, open: { outline: true, terminal: true }, leftW: 320, rightW: 360 },
    });
    const dock = TestBed.inject(DockService);

    registerTerminal();

    expect(dock.leftIds()).toEqual(['calendar', 'files', 'terminal']);
    expect(dock.hasBottom()).toBe(false);
    expect(dock.layout().foldedSides).toEqual([]);
    expect(dock.shown('terminal')).toBe(true);
  });
});
