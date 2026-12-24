import { TestBed } from '@angular/core/testing';
import type { ViewPresetLayout } from '../../../shared/plugin-api/renderer';
import { VIEW_FRAME } from '../../../shared/view-frame';
import { DockService } from './dock.service';
import { FRAME_REVISION } from './frame-migration';
import { NOTES_LAYOUT } from './notes-layout';
import { WidgetRegistryService } from './widget-registry.service';
import { presetDescription } from './preset-description';

type Panel = readonly [string, 'left' | 'right', number];

interface Strips {
  left: string[];
  right: string[];
}

/**
 * The panels of the frame and a plugin's two views on it, as plugins register them: the id, the descriptor's dock
 * and its order. Calendar and Files are registered before any of them.
 */
const ON_THE_FRAME: readonly Panel[] = [
  ['assistant', 'right', 10],
  ['backlinks', 'right', 30],
  ['outline', 'right', 20],
  ['find', 'left', 30],
  ['tasks', 'right', 35],
  ['git', 'left', 60],
  ['orders', 'left', 70],
  ['people', 'left', 75],
];

/** A panel of another plugin: in the right dock by its descriptor, not on the frame. */
const ONE: readonly Panel[] = [
  ['assistant', 'right', 10],
  ['review', 'right', 5],
  ['backlinks', 'right', 30],
  ['outline', 'right', 20],
  ['find', 'left', 30],
  ['tasks', 'right', 35],
  ['git', 'left', 60],
  ['orders', 'left', 70],
  ['people', 'left', 75],
];

/** Two panels of other plugins more, one per dock; `planner` registers before `review` although its order is the higher. */
const TWO: readonly Panel[] = [
  ['assistant', 'right', 10],
  ['planner', 'right', 8],
  ['review', 'right', 5],
  ['backlinks', 'right', 30],
  ['outline', 'right', 20],
  ['find', 'left', 30],
  ['tasks', 'right', 35],
  ['templates', 'left', 40],
  ['git', 'left', 60],
  ['orders', 'left', 70],
  ['people', 'left', 75],
];

const onTheFrame = (id: string): boolean =>
  (VIEW_FRAME.left as readonly string[]).includes(id) || (VIEW_FRAME.right as readonly string[]).includes(id);

/** The strips of the frame with `panels` registered: the frame's panels in the frame's order, then every other panel of a dock in the registry's order. */
function stripsOf(panels: readonly Panel[]): Strips {
  const rest = (dock: 'left' | 'right'): string[] =>
    panels
      .filter(([id, side]) => side === dock && !onTheFrame(id))
      .sort((a, b) => a[2] - b[2])
      .map(([id]) => id);
  return { left: [...VIEW_FRAME.left, ...rest('left')], right: [...VIEW_FRAME.right, ...rest('right')] };
}

/** A plugin's view on the frame, other panels open. */
function framePreset(open: readonly string[]): ViewPresetLayout {
  return { frame: true, bottom: [], open, folded: [] };
}

function register(registry: WidgetRegistryService, [id, defaultDock, order]: Panel): void {
  registry.registerPluginWidget({ id, title: id, defaultDock, defaultOpen: false, defaultFlex: 100, order, mount: () => () => undefined });
}

function strips(dock: DockService): Strips {
  return { left: dock.leftIds(), right: dock.rightIds() };
}

function openPanels(dock: DockService, side: 'left' | 'right'): string[] {
  return dock.idsFor(side).filter((id) => !dock.closed(id));
}

describe('one frame for the three default views (req-740, D-171)', () => {
  const CASES: readonly (readonly [string, readonly Panel[]])[] = [
    ['no panel off the frame', ON_THE_FRAME],
    ['one panel off the frame', ONE],
    ['two panels off the frame, one per dock', TWO],
  ];
  const VIEWS: readonly (readonly [string, readonly string[]])[] = [
    ['acme.work', ['orders', 'assistant']],
    ['acme.people', ['people', 'assistant']],
  ];

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('drey.views.framed', JSON.stringify(VIEWS.map(([id]) => id)));
  });

  for (const [name, panels] of CASES) {
    for (const [orderName, order] of [
      ['as listed', panels],
      ['in reverse', [...panels].reverse()],
    ] as const) {
      it(`the strips of Notes and two views on it are equal, panel for panel, with ${name} (registered ${orderName})`, () => {
        TestBed.configureTestingModule({});
        const registry = TestBed.inject(WidgetRegistryService);
        const dock = TestBed.inject(DockService);
        for (const panel of order) {
          register(registry, panel);
          TestBed.tick();
        }
        const expected = stripsOf(panels);

        // Notes as a fresh install builds it while the plugins register, one panel at a time.
        expect(strips(dock)).toEqual(expected);
        expect(dock.dockWidth('left')).toBe(320);
        expect(dock.dockWidth('right')).toBe(360);
        // ... and a reset builds it at once: the same lists.
        dock.reset();
        expect(strips(dock)).toEqual(expected);

        for (const [id, open] of VIEWS) {
          dock.layOut(id, presetDescription(framePreset(open)));
          dock.switchView(id);
          expect({ view: id, ...strips(dock) }).toEqual({ view: id, ...expected });
          expect(openPanels(dock, 'left')).toEqual([open[0]]);
          expect(openPanels(dock, 'right')).toEqual(['assistant']);
          expect(dock.bottomIds()).toEqual([]);
          expect([dock.dockWidth('left'), dock.dockWidth('right')]).toEqual([320, 360]);
        }

        dock.switchView('notes');
        expect(strips(dock)).toEqual(expected);
        expect(openPanels(dock, 'left')).toEqual(['calendar', 'files']);
        expect(openPanels(dock, 'right')).toEqual(['find', 'tasks', 'outline']);
      });
    }
  }

  it('Notes opens on the frame', () => {
    expect(NOTES_LAYOUT.leftW).toBe(VIEW_FRAME.leftW);
    expect(NOTES_LAYOUT.rightW).toBe(VIEW_FRAME.rightW);
    for (const id of [...(NOTES_LAYOUT.open ?? []), ...(NOTES_LAYOUT.collapsed ?? [])]) {
      expect(onTheFrame(id)).toBe(true);
    }
  });

  it('"Reset layout" returns a view of the frame to it', () => {
    TestBed.configureTestingModule({});
    const registry = TestBed.inject(WidgetRegistryService);
    const dock = TestBed.inject(DockService);
    for (const panel of TWO) {
      register(registry, panel);
      TestBed.tick();
    }
    const preset = framePreset(['orders', 'assistant']);
    dock.layOut('acme.work', presetDescription(preset));
    dock.switchView('acme.work');
    dock.move('outline', 'left', 0);
    dock.move('calendar', 'right', 0);
    dock.setDockWidth('left', 500);
    dock.toggle('orders');

    dock.reset(preset);

    expect(strips(dock)).toEqual(stripsOf(TWO));
    expect([dock.dockWidth('left'), dock.dockWidth('right')]).toEqual([320, 360]);
    expect(openPanels(dock, 'left')).toEqual(['orders']);
  });

  it("a panel of a plugin that registers later stands after the frame's panels of its dock in every view, and is back there when it is switched on again", () => {
    TestBed.configureTestingModule({});
    const registry = TestBed.inject(WidgetRegistryService);
    const dock = TestBed.inject(DockService);
    for (const panel of ONE) {
      register(registry, panel);
      TestBed.tick();
    }
    dock.layOut('acme.work', presetDescription(framePreset(['orders', 'assistant'])));
    dock.layOut('acme.people', presetDescription(framePreset(['people', 'assistant'])));
    dock.switchView('acme.people');

    // The plugin registers its panel while the second view is active.
    register(registry, ['late', 'left', 35]);
    TestBed.tick();
    const left = stripsOf([...ONE, ['late', 'left', 35]]).left;
    expect(dock.leftIds()).toEqual(left);
    dock.switchView('acme.work');
    expect(dock.leftIds()).toEqual(left);
    dock.switchView('notes');
    expect(dock.leftIds()).toEqual(left);

    // Switched off in Settings and on again: back at the same place.
    dock.reconcileEnabled(new Set(['late']));
    expect(dock.leftIds()).toEqual(left.filter((id) => id !== 'late'));
    dock.reconcileEnabled(new Set());
    expect(dock.leftIds()).toEqual(left);
  });

  it("a panel that a view on the frame opens itself comes before the panels of the strip nobody named, the Assistant moved there by hand too", () => {
    const notes = { dock: { left: ['calendar', 'assistant', 'files', 'git'], right: ['find', 'outline', 'backlinks'], bottom: [] }, open: { files: true }, leftW: 333, rightW: 444 };
    localStorage.setItem('drey.dock', JSON.stringify({ active: 'notes', frame: FRAME_REVISION, views: { notes } }));
    TestBed.configureTestingModule({});
    const registry = TestBed.inject(WidgetRegistryService);
    const dock = TestBed.inject(DockService);
    for (const panel of ON_THE_FRAME.slice(0, 6)) {
      register(registry, panel);
      TestBed.tick();
    }

    // The plugin is switched on: its views say what they open, then its panels register, and another plugin's.
    dock.frameViews.declare('acme.work', true, ['orders', 'assistant']);
    dock.frameViews.declare('acme.people', true, ['people', 'assistant']);
    for (const panel of [['templates', 'left', 40], ['orders', 'left', 70], ['people', 'left', 75]] as const) {
      register(registry, panel);
      TestBed.tick();
    }

    expect(dock.leftIds()).toEqual(['calendar', 'orders', 'people', 'assistant', 'files', 'git', 'templates']);
    // A layout built at once has the same order.
    dock.reset();
    expect(dock.leftIds()).toEqual(['calendar', 'files', 'git', 'orders', 'people', 'templates']);
  });

  it("in the stored layout of a frame view, read at a start, a panel that registers after the read takes the frame's rule", () => {
    const work = { dock: { left: ['calendar', 'files'], right: [] }, open: {}, leftW: 320, rightW: 360 };
    localStorage.setItem('drey.dock', JSON.stringify({ active: 'acme.work', frame: FRAME_REVISION, views: { 'acme.work': work } }));
    TestBed.configureTestingModule({});
    const registry = TestBed.inject(WidgetRegistryService);
    const dock = TestBed.inject(DockService);
    expect(dock.activeViewId()).toBe('acme.work');

    // The plugins register a moment after the layout was read.
    for (const panel of TWO) {
      register(registry, panel);
      TestBed.tick();
    }

    expect(strips(dock)).toEqual(stripsOf(TWO));
  });

  it('a preset of another plugin is not on the frame: its lists stand as declared, its widths are the defaults of a preset', () => {
    TestBed.configureTestingModule({});
    const registry = TestBed.inject(WidgetRegistryService);
    const dock = TestBed.inject(DockService);
    for (const panel of TWO) {
      register(registry, panel);
      TestBed.tick();
    }
    const preset: ViewPresetLayout = { left: ['orders'], right: ['assistant'], bottom: [], open: ['orders', 'assistant'] };

    dock.layOut('acme.review', presetDescription(preset));
    dock.switchView('acme.review');

    expect(dock.leftIds()).toEqual(['calendar', 'files', 'find', 'templates', 'git', 'orders', 'people']);
    expect(dock.rightIds()).toEqual(['review', 'planner', 'assistant', 'outline', 'backlinks', 'tasks']);
    expect(openPanels(dock, 'left')).toEqual(['orders']);
    expect(openPanels(dock, 'right')).toEqual(['assistant']);
    // A panel the preset names nowhere stays in its default dock, closed.
    expect(dock.sideOf('find')).toBe('left');
    expect(dock.sideOf('outline')).toBe('right');
    expect(dock.dockWidth('left')).toBe(256);
    expect(dock.dockWidth('right')).toBe(380);
  });
});
