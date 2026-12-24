import { TestBed } from '@angular/core/testing';
import { PaneService } from '../panes';
import { SettingsService } from '../services/settings.service';
import { DockService } from './dock.service';
import { CORE_WIDGETS } from './widget-registry';
import { WidgetRegistryService } from './widget-registry.service';

/** A right-dock panel closed by default, the stand-in for the core right-dock panel the specs lean on; the frame and the Notes layout name Outline there. */
function registerOutline(): void {
  const registry = TestBed.inject(WidgetRegistryService);
  if (registry.descriptor('outline') === undefined) {
    registry.registerPluginWidget({
      id: 'outline',
      title: 'Outline',
      defaultDock: 'right',
      defaultOpen: false,
      defaultFlex: 300,
      order: 15,
      mount: () => () => undefined,
    });
  }
}

/** A closed-by-default left panel, the stand-in for the removed Open windows panel (req-479). */
function registerStub(): void {
  registerOutline();
  const registry = TestBed.inject(WidgetRegistryService);
  if (registry.descriptor('stub') === undefined) {
    registry.registerPluginWidget({
      id: 'stub',
      title: 'Stub',
      defaultDock: 'left',
      defaultOpen: false,
      defaultFlex: 150,
      order: 50,
      status: () => '0',
      mount: () => () => undefined,
    });
  }
}

describe('DockService', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
  });

  function make(): DockService {
    return (registerStub(), TestBed.inject(DockService));
  }

  it('starts from the Notes layout (req-425)', () => {
    const dock = make();
    // Of the core panels: Calendar and Files open on the left, Outline folded to its header on the right.
    expect(dock.leftIds()).toEqual(['calendar', 'files', 'stub']);
    expect(dock.rightIds()).toEqual(['outline']);
    expect(dock.bottomIds()).toEqual([]);
    expect(['calendar', 'files', 'stub', 'outline'].filter((id) => !dock.closed(id))).toEqual(['calendar', 'files', 'outline']);
    expect(dock.collapsed('outline')).toBe(true);
    expect(dock.collapsed('calendar')).toBe(false);
    expect(dock.dockWidth('left')).toBe(320);
    expect(dock.dockWidth('right')).toBe(360);
    expect(dock.dockHeight()).toBe(280);
  });

  it('a plugin panel that registers after a fresh layout follows the Notes layout (req-425)', () => {
    const registry = TestBed.inject(WidgetRegistryService);
    const dock = make();
    const widget = (id: string, defaultDock: 'left' | 'right', defaultOpen: boolean, order: number) => ({
      id,
      title: id,
      defaultDock,
      defaultOpen,
      defaultFlex: 100,
      order,
      mount: () => () => undefined,
    });
    registry.registerPluginWidget(widget('assistant', 'right', true, 10));
    registry.registerPluginWidget(widget('find', 'left', false, 30));
    registry.registerPluginWidget(widget('orders', 'left', false, 70));
    TestBed.tick();
    expect(dock.rightIds()).toContain('find');
    expect(dock.leftIds()).not.toContain('find');
    expect(dock.closed('find')).toBe(false); // Find opens on the right
    expect(dock.closed('assistant')).toBe(true); // the Assistant waits as an icon
    expect(dock.closed('orders')).toBe(true); // a panel the layout does not name keeps its own default
    expect(dock.leftIds()).toContain('orders');
  });

  it('lays out a fresh layout as the frame does -- its panels in the frame\'s order, every other panel after them -- and reads the same after a reset (board 7p, SDK 1.60, D-171)', () => {
    const registry = TestBed.inject(WidgetRegistryService);
    const widget = (id: string, defaultDock: 'left' | 'right', order: number) => ({
      id,
      title: id,
      defaultDock,
      defaultOpen: id === 'assistant',
      defaultFlex: 100,
      order,
      mount: () => () => undefined,
    });
    // Registered in plugin-folder order (alphabetical), as the host activates them.
    for (const w of [
      widget('assistant', 'right', 10),
      widget('backlinks', 'right', 30),
      widget('git', 'left', 60),
      widget('outline', 'right', 20),
      widget('find', 'left', 30),
      widget('tasks', 'right', 35),
      widget('templates', 'left', 40),
      widget('orders', 'left', 70),
    ]) {
      registry.registerPluginWidget(w);
    }
    const dock = make();
    // The frame (req-425, D-171): Search moves right and opens with Tasks under it; Outline is folded; the Assistant
    // waits. Templates, the stub and Orders, not on the frame, stand after the frame's panels, in the registry's order.
    const left = ['calendar', 'files', 'git', 'templates', 'stub', 'orders'];
    const right = ['find', 'tasks', 'outline', 'backlinks', 'assistant'];
    expect(dock.leftIds()).toEqual(left);
    expect(dock.rightIds()).toEqual(right);
    expect(left.filter((id) => !dock.closed(id))).toEqual(['calendar', 'files']);
    expect(right.filter((id) => !dock.closed(id))).toEqual(['find', 'tasks', 'outline']);
    expect(right.filter((id) => dock.collapsed(id))).toEqual(['outline']);

    dock.move('orders', 'right', 0);
    dock.move('calendar', 'left', 7);
    dock.reset();
    expect(dock.leftIds()).toEqual(left);
    expect(dock.rightIds()).toEqual(right);
  });

  it('the Notes layout orders the panels it names whatever order they register in after the dock is built, and a reset reads the same (req-456)', () => {
    const registry = TestBed.inject(WidgetRegistryService);
    const dock = make();
    const widget = (id: string, defaultDock: 'left' | 'right', order: number) => ({
      id,
      title: id,
      defaultDock,
      defaultOpen: id === 'assistant',
      defaultFlex: 100,
      order,
      mount: () => () => undefined,
    });
    // The e2e's order: the Assistant first, Backlinks last (the Outline stand-in is there from the start); two batches, as plugins activate.
    for (const batch of [
      [widget('assistant', 'right', 10), widget('find', 'left', 30), widget('git', 'left', 60)],
      [widget('backlinks', 'right', 30), widget('templates', 'left', 40), widget('orders', 'left', 70)],
    ]) {
      for (const w of batch) {
        registry.registerPluginWidget(w);
      }
      TestBed.tick();
    }
    const right = ['find', 'outline', 'backlinks', 'assistant'];
    expect(dock.rightIds()).toEqual(right);
    // Templates, the stub and Orders, not on the frame, follow after its panels in the registry's order (D-171).
    expect(dock.leftIds()).toEqual(['calendar', 'files', 'git', 'templates', 'stub', 'orders']);
    const fresh = JSON.stringify([dock.leftIds(), dock.rightIds(), dock.bottomIds()]);
    dock.move('orders', 'right', 0);
    dock.reset();
    expect(JSON.stringify([dock.leftIds(), dock.rightIds(), dock.bottomIds()])).toBe(fresh);
  });

  describe('folding a side dock (the titlebar toggles)', () => {
    it('folds and unfolds a side, keeping its panels, and persists it', () => {
      const dock = make();
      const before = dock.leftIds();
      expect(dock.sideFolded('left')).toBe(false);

      dock.toggleSide('left');
      expect(dock.sideFolded('left')).toBe(true);
      expect(dock.sideFolded('right')).toBe(false);
      expect(dock.leftIds()).toEqual(before);
      expect(JSON.parse(localStorage.getItem('drey.dock')!).views.notes.foldedSides).toEqual(['left']);

      dock.toggleSide('left');
      expect(dock.sideFolded('left')).toBe(false);
    });

    it('restores the folded sides from storage and ignores junk', () => {
      localStorage.setItem('drey.dock', JSON.stringify({ foldedSides: ['right', 'bottom', 7] }));
      const dock = make();
      expect(dock.sideFolded('right')).toBe(true);
      expect(dock.sideFolded('left')).toBe(false);
      expect(dock.sideFolded('bottom')).toBe(true); // the bottom dock folds as a whole too (req-459)
    });

    it('revealing a panel unfolds the dock it sits in', () => {
      const dock = make();
      dock.toggleSide('left');
      dock.openAndExpand('files');
      expect(dock.sideFolded('left')).toBe(false);
    });

    it('a drop into a folded dock keeps it open; reset unfolds everything', () => {
      const dock = make();
      dock.toggleSide('right');
      dock.move('calendar', 'right', 0);
      expect(dock.sideFolded('right')).toBe(false);

      dock.toggleSide('left');
      dock.reset();
      expect(dock.sideFolded('left')).toBe(false);
    });
  });

  it('moves a panel into the bottom dock and keeps its minimum height', () => {
    const dock = make();
    dock.move('calendar', 'bottom', 0);
    expect(dock.bottomIds()).toEqual(['calendar']);
    expect(dock.leftIds()).toEqual(['files', 'stub']);
    dock.setBottomHeight(10);
    expect(dock.dockHeight()).toBe(100);
    dock.setBottomHeight(9000);
    expect(dock.dockHeight()).toBe(9000);
  });

  it('the title bar bottom toggle folds the whole bottom dock away and shows it again, the panels keeping their open state (req-434, req-459)', () => {
    const dock = make();
    dock.move('calendar', 'bottom', 0);
    dock.move('files', 'bottom', 1);
    dock.openAndExpand('calendar');
    expect(dock.bottomOpen()).toBe(true);
    dock.toggleBottom();
    expect(dock.bottomOpen()).toBe(false);
    expect(dock.sideFolded('bottom')).toBe(true);
    expect(dock.bottomIds()).toEqual(['calendar', 'files']);
    expect(dock.closed('calendar')).toBe(false); // the flags are untouched
    dock.toggleBottom();
    expect(dock.sideFolded('bottom')).toBe(false);
    expect(dock.bottomOpen()).toBe(true);
  });

  it('the toggle also hides a bottom dock with ONE panel, which has no strip to be closed into, and its state matches what is drawn (req-459)', () => {
    const dock = make();
    dock.move('calendar', 'bottom', 0);
    expect(dock.soloBottom('calendar')).toBe(true);
    expect(dock.bottomOpen()).toBe(true);
    dock.toggleBottom();
    expect(dock.sideFolded('bottom')).toBe(true);
    expect(dock.bottomOpen()).toBe(false);
    expect(dock.soloBottom('calendar')).toBe(true); // the exception stays: folding is the dock's, not the panel's
    dock.toggleBottom();
    expect(dock.sideFolded('bottom')).toBe(false);
    expect(dock.bottomOpen()).toBe(true);
  });

  it('a folded bottom dock is stored, comes back from a reset unfolded, and opening one of its panels shows it again (req-459)', () => {
    const dock = make();
    dock.move('calendar', 'bottom', 0);
    dock.move('files', 'bottom', 1);
    dock.toggleBottom();
    expect(JSON.parse(localStorage.getItem('drey.dock')!).views.notes.foldedSides).toEqual(['bottom']);
    dock.toggle('files'); // open, but off the screen with its dock: the toggle shows it (D-184)
    expect(dock.sideFolded('bottom')).toBe(false);
    expect(dock.closed('files')).toBe(false);
    dock.toggleBottom();
    expect(dock.sideFolded('bottom')).toBe(true);
    dock.reset();
    expect(dock.sideFolded('bottom')).toBe(false);
  });

  it('with every panel of a bottom strip closed the toggle opens them all, as before (req-434)', () => {
    const dock = make();
    dock.move('calendar', 'bottom', 0);
    dock.move('files', 'bottom', 1);
    dock.toggle('calendar'); // closes: it was open
    dock.toggle('files'); // closes: it was open
    expect(dock.bottomOpen()).toBe(false);
    dock.toggleBottom();
    expect(dock.bottomOpen()).toBe(true);
    expect(dock.noneOpen('bottom')).toBe(false);
  });

  it('the only panel of the bottom dock is never closed, no strip to close it into (board 7e): its toggle folds the dock (D-184)', () => {
    const dock = make();
    dock.move('calendar', 'bottom', 0);
    expect(dock.soloBottom('calendar')).toBe(true);
    dock.toggle('calendar');
    expect(dock.closed('calendar')).toBe(false);
    expect(dock.noneOpen('bottom')).toBe(false);
    expect(dock.sideFolded('bottom')).toBe(true);
    // A second panel brings the strip back; the first one is still open in it.
    dock.move('files', 'bottom', 1);
    expect(dock.soloBottom('calendar')).toBe(false);
    expect(dock.closed('calendar')).toBe(false);
  });

  it('a bottom dock whose panels are all folded to their headers shows no body, so it takes no stored height (D-129)', () => {
    const dock = make();
    dock.move('calendar', 'bottom', 0);
    expect(dock.noBodyShown('bottom')).toBe(false);
    dock.toggleCollapsed('calendar');
    // The solo panel is still open (board 7e), but only its header shows.
    expect(dock.noneOpen('bottom')).toBe(false);
    expect(dock.noBodyShown('bottom')).toBe(true);
    dock.move('files', 'bottom', 1);
    expect(dock.noBodyShown('bottom')).toBe(false);
    dock.toggleCollapsed('files');
    expect(dock.noBodyShown('bottom')).toBe(true);
    dock.toggleCollapsed('calendar');
    expect(dock.noBodyShown('bottom')).toBe(false);
  });

  it('drops widget ids the registry no longer knows from a stored blob (the removed entry panel)', () => {
    localStorage.setItem(
      'drey.dock',
      JSON.stringify({
        // `assistant` is a plugin widget id now (ADR-0044) -- unknown to the
        // core registry, so it folds out of the stored blob.
        dock: {
          left: ['calendar', 'files', 'search', 'stub'],
          right: ['assistant'],
          bottom: ['entry'],
        },
      }),
    );
    const dock = make();
    expect(dock.bottomIds()).toEqual([]);
    expect(dock.rightIds()).toEqual(['outline']);
    expect(dock.leftIds()).toEqual(['calendar', 'files', 'stub']);
  });

  it('promotes a header press to a drag only past the movement threshold', () => {
    const dock = make();
    expect(dock.dragActive()).toBe(false);
    dock.beginHeaderPress('calendar', 'Calendar', new MouseEvent('mousedown', { button: 0 }));
    // A tiny jitter is still a click, not a drag.
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 2, clientY: 1 }));
    expect(dock.dragActive()).toBe(false);
    // Past the threshold it becomes a drag.
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 40, clientY: 30 }));
    expect(dock.dragActive()).toBe(true);
    window.dispatchEvent(new MouseEvent('mouseup'));
    expect(dock.dragActive()).toBe(false);
  });

  describe('editor band drag', () => {
    it('promotes past the threshold and focuses the pane on a plain click', () => {
      const dock = make();
      const panes = TestBed.inject(PaneService);
      panes.open('a.md');
      panes.detachToDock('p1', 'right');

      dock.beginEditorBandPress('p1', 'a.md', new MouseEvent('mousedown', { button: 0 }));
      panes.focus('p2'); // the centre placeholder -- a click must pull focus back
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 1, clientY: 1 }));
      window.dispatchEvent(new MouseEvent('mouseup'));
      expect(dock.dragActive()).toBe(false);
      expect(panes.focusedId()).toBe('p1');
    });

    it('carries the editor payload and never shows a widget drop index', () => {
      const dock = make();
      const panes = TestBed.inject(PaneService);
      panes.open('a.md');
      panes.detachToDock('p1', 'right');

      dock.beginEditorBandPress('p1', 'a.md', new MouseEvent('mousedown', { button: 0 }));
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 40, clientY: 30 }));
      expect(dock.dragActive()).toBe(true);
      expect(dock.dropDock()).not.toBeNull();
      expect(dock.dropIndex()).toBeNull(); // no widget drop-lines during an editor drag
      window.dispatchEvent(new MouseEvent('mouseup'));
      expect(dock.dragActive()).toBe(false);
    });

    it('re-docks to the target side on drop', () => {
      const dock = make();
      const panes = TestBed.inject(PaneService);
      panes.open('a.md');
      panes.detachToDock('p1', 'right');

      dock.beginEditorBandPress('p1', 'a.md', new MouseEvent('mousedown', { button: 0 }));
      // Simulate the move/end pair over the left dock's registered element.
      const leftEl = document.createElement('div');
      Object.defineProperty(leftEl, 'getBoundingClientRect', {
        value: () => ({ left: 0, right: 200, top: 0, bottom: 800, width: 200, height: 800 }),
      });
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 40, clientY: 30 }));
      dock.registerDockEl('left', leftEl);
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 100, clientY: 30 }));
      window.dispatchEvent(new MouseEvent('mouseup'));
      expect(panes.dockPane('left')).toBe('p1');
      expect(panes.dockPane('right')).toBeNull();
    });

    it('reattaches to the centre on a centre drop', () => {
      const dock = make();
      const panes = TestBed.inject(PaneService);
      panes.open('a.md');
      panes.detachToDock('p1', 'right');

      dock.beginEditorBandPress('p1', 'a.md', new MouseEvent('mousedown', { button: 0 }));
      // No dock element covers the pointer -- the editor fallback is 'center'.
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 40, clientY: 30 }));
      expect(dock.dropDock()).toBe('center');
      window.dispatchEvent(new MouseEvent('mouseup'));
      expect(panes.dockPane('right')).toBeNull();
      expect(panes.regionOf('p1')).toBe('center');
    });
  });

  it('treats a strip press with no movement as a toggle', () => {
    const dock = make();
    expect(dock.closed('calendar')).toBe(false);
    dock.beginStripPress('calendar', 'Calendar', new MouseEvent('mousedown', { button: 0 }));
    window.dispatchEvent(new MouseEvent('mouseup'));
    expect(dock.closed('calendar')).toBe(true);
    expect(dock.dragActive()).toBe(false);
  });

  it('a header press with no movement changes nothing (board 9a: the header only drags)', () => {
    const dock = make();
    dock.beginHeaderPress('calendar', 'Calendar', new MouseEvent('mousedown', { button: 0 }));
    window.dispatchEvent(new MouseEvent('mouseup'));
    expect(dock.closed('calendar')).toBe(false);
    expect(dock.collapsed('calendar')).toBe(false);
    expect(dock.dragActive()).toBe(false);
  });

  describe('folding a panel to its header (the chevron)', () => {
    it('folds and unfolds; the panel stays open', () => {
      const dock = make();
      dock.toggleCollapsed('files');
      expect(dock.collapsed('files')).toBe(true);
      expect(dock.closed('files')).toBe(false);
      dock.toggleCollapsed('files');
      expect(dock.collapsed('files')).toBe(false);
    });

    it('revealing a panel shows its body', () => {
      const dock = make();
      dock.toggleCollapsed('files');
      dock.openAndExpand('files');
      expect(dock.collapsed('files')).toBe(false);

      dock.toggleCollapsed('files');
      dock.toggle('files');
      dock.toggle('files');
      expect(dock.closed('files')).toBe(false);
      expect(dock.collapsed('files')).toBe(false);
    });

    it('a splitter skips a folded panel', () => {
      const dock = make();
      dock.toggle('stub'); // a strip icon by default (board 7p)
      expect(dock.nextOpenId('calendar')).toBe('files');
      dock.toggleCollapsed('files');
      expect(dock.nextOpenId('calendar')).toBe('stub');
    });

    it('round-trips through persistence and belongs to the view', () => {
      const first = make();
      first.toggleCollapsed('files');

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({});
      const second = (registerStub(), TestBed.inject(DockService));
      expect(second.collapsed('files')).toBe(true);

      second.switchView('other');
      expect(second.collapsed('files')).toBe(false);
      second.switchView('notes');
      expect(second.collapsed('files')).toBe(true);
    });

    it('a layout stored before folding reads as nothing folded', () => {
      const dock = make();
      const { collapsed: _none, ...old } = dock.layout();
      dock.applyLayout(old as ReturnType<DockService['layout']>);
      expect(dock.layout().collapsed).toEqual({});
    });
  });

  it('the header menu moves a panel to the end of another dock', () => {
    const dock = make();
    dock.moveToDock('calendar', 'right');
    expect(dock.sideOf('calendar')).toBe('right');
    expect(dock.leftIds()).not.toContain('calendar');
    dock.moveToDock('files', 'right');
    expect(dock.rightIds().slice(-2)).toEqual(['calendar', 'files']);
  });

  describe('a plugin panel, which registers after the layout is read', () => {
    function plugin(registry: WidgetRegistryService, id: string): void {
      registry.registerPluginWidget({
        id,
        title: id,
        defaultDock: 'left',
        defaultOpen: false,
        defaultFlex: 100,
        mount: () => () => undefined,
      });
    }

    it('takes its stored dock, slot, weight, open and folded state', () => {
      localStorage.setItem(
        'drey.dock',
        JSON.stringify({
          active: 'notes',
          views: {
            notes: {
              dock: { left: ['calendar', 'files'], right: ['spec', 'stub'], bottom: [] },
              open: { calendar: true, files: true, stub: true, spec: true },
              flexes: { spec: 77 },
              collapsed: { spec: true },
            },
          },
        }),
      );
      const dock = make();
      plugin(TestBed.inject(WidgetRegistryService), 'spec');
      TestBed.tick();
      // Outline, which the stored layout never had, took its place on the frame first: before every panel the
      // frame does not name (D-171). Then the plugin's panel, where the stored layout had it: before the stub.
      expect(dock.rightIds()).toEqual(['outline', 'spec', 'stub']);
      expect(dock.closed('spec')).toBe(false);
      expect(dock.collapsed('spec')).toBe(true);
      expect(dock.flexOf('spec')).toBe(77);
    });

    it('goes to its default dock when the stored layout never had it', () => {
      const dock = make();
      plugin(TestBed.inject(WidgetRegistryService), 'spec');
      TestBed.tick();
      expect(dock.sideOf('spec')).toBe('left');
      expect(dock.closed('spec')).toBe(true);
    });

    it('a parked view keeps its plugin panels until it is switched to', () => {
      localStorage.setItem(
        'drey.dock',
        JSON.stringify({
          active: 'notes',
          views: {
            notes: {},
            work: { dock: { left: ['calendar'], right: ['spec'], bottom: [] }, open: { spec: true } },
          },
        }),
      );
      const dock = make();
      plugin(TestBed.inject(WidgetRegistryService), 'spec');
      TestBed.tick();
      dock.switchView('work');
      expect(dock.rightIds()).toEqual(['spec', 'outline']);
      expect(dock.closed('spec')).toBe(false);
    });
  });

  describe('toggle (strip icon / header menu / View menu)', () => {
    it('closes and reopens a panel, which keeps its dock slot', () => {
      const dock = make();
      dock.toggle('files');
      expect(dock.closed('files')).toBe(true);
      expect(dock.leftIds()).toEqual(['calendar', 'files', 'stub']);
      dock.toggle('files');
      expect(dock.closed('files')).toBe(false);
    });

    it('closing the last open panel of a side dock folds the dock away', () => {
      const dock = make();
      dock.toggle('calendar');
      expect(dock.sideFolded('left')).toBe(false);
      dock.toggle('files'); // Stub is closed by default (board 7p)
      expect(dock.noneOpen('left')).toBe(true);
      expect(dock.sideFolded('left')).toBe(true);
    });

    it('opening a panel unfolds its dock', () => {
      const dock = make();
      for (const id of ['calendar', 'files']) {
        dock.toggle(id);
      }
      dock.toggle('files');
      expect(dock.sideFolded('left')).toBe(false);
      expect(dock.closed('files')).toBe(false);
    });

    it('a side dock holding an editor band stays when its last panel closes', () => {
      const dock = make();
      const panes = TestBed.inject(PaneService);
      panes.open('a.md');
      panes.detachToDock('p1', 'left');
      for (const id of ['calendar', 'files']) {
        dock.toggle(id);
      }
      expect(dock.sideFolded('left')).toBe(false);
    });

    it('the bottom dock never folds -- it just reports nothing open', () => {
      const dock = make();
      // Two panels: a lone bottom panel has no strip and never closes (board 7e).
      dock.move('stub', 'bottom', 0);
      dock.move('calendar', 'bottom', 1);
      dock.toggle('calendar'); // Stub starts closed (board 7p)
      expect(dock.noneOpen('bottom')).toBe(true);
      expect(dock.sideFolded('bottom')).toBe(false);
    });

    it('a closed panel can be moved to another dock and stays closed', () => {
      const dock = make();
      expect(dock.closed('stub')).toBe(true); // board 7p
      dock.move('stub', 'right', 0);
      expect(dock.rightIds()).toEqual(['stub', 'outline']);
      expect(dock.closed('stub')).toBe(true);
    });

    it('round-trips the open state through persistence', () => {
      const first = make();
      first.toggle('files');

      TestBed.resetTestingModule();
      TestBed.configureTestingModule({});
      const second = (registerStub(), TestBed.inject(DockService));
      expect(second.closed('files')).toBe(true);
      expect(second.leftIds()).toEqual(['calendar', 'files', 'stub']);
    });
  });

  describe('a panel drag over the icon strip', () => {
    function rectEl(left: number, top: number, width: number, height: number): HTMLElement {
      const el = document.createElement('div');
      Object.defineProperty(el, 'getBoundingClientRect', {
        value: () => ({ left, top, width, height, right: left + width, bottom: top + height }),
      });
      return el;
    }

    it('takes the drop slot from the icons under the pointer', () => {
      const dock = make();
      dock.registerDockEl('left', rectEl(0, 0, 248, 800));
      dock.registerStripEl('calendar', rectEl(8, 4, 24, 24));
      dock.registerStripEl('files', rectEl(34, 4, 24, 24));
      dock.registerStripEl('stub', rectEl(60, 4, 24, 24));

      dock.beginHeaderPress('stub', 'Stub', new MouseEvent('mousedown', { button: 0 }));
      // Left half of the `files` icon: the slot before it.
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 40, clientY: 16 }));
      expect(dock.dropDock()).toBe('left');
      expect(dock.dropIndex()).toBe(1);
      // Past the last icon: the end of the row.
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 200, clientY: 16 }));
      expect(dock.dropIndex()).toBe(3);
      // Below the strip the panel stack decides; with no open panel box
      // registered that is the end of the list.
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 40, clientY: 300 }));
      expect(dock.dropIndex()).toBe(3);

      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 10, clientY: 16 }));
      window.dispatchEvent(new MouseEvent('mouseup'));
      expect(dock.leftIds()).toEqual(['stub', 'calendar', 'files']);
    });

    it('skips a closed panel (no box) when the stack decides the slot', () => {
      const dock = make();
      dock.registerDockEl('left', rectEl(0, 0, 248, 800));
      dock.registerPanelEl('calendar', rectEl(0, 0, 0, 0)); // closed: display none
      dock.registerPanelEl('files', rectEl(0, 100, 248, 200));
      dock.registerPanelEl('stub', rectEl(0, 300, 248, 200));

      dock.beginHeaderPress('stub', 'Stub', new MouseEvent('mousedown', { button: 0 }));
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 40, clientY: 120 }));
      expect(dock.dropIndex()).toBe(1); // before `files`, not before the boxless `calendar`
      window.dispatchEvent(new MouseEvent('mouseup'));
    });
  });

  it('nextOpenId skips closed neighbours and stops at the end', () => {
    const dock = make();
    dock.toggle('stub'); // a strip icon by default (board 7p)
    // left: [calendar, files, stub]
    expect(dock.nextOpenId('calendar')).toBe('files');
    expect(dock.nextOpenId('files')).toBe('stub');
    expect(dock.nextOpenId('stub')).toBeNull(); // last open panel
    dock.toggle('files');
    expect(dock.nextOpenId('calendar')).toBe('stub');
  });

  it('moves a panel across docks at the requested slot', () => {
    const dock = make();
    dock.move('calendar', 'right', 0);
    expect(dock.leftIds()).toEqual(['files', 'stub']);
    expect(dock.rightIds()).toEqual(['calendar', 'outline']);
  });

  it('reorders within a dock (drop-line index is pre-removal)', () => {
    const dock = make();
    // Move `calendar` to sit after `files`: visual slot 2 in the original list.
    dock.move('calendar', 'left', 2);
    expect(dock.leftIds()).toEqual([
      'files',
      'calendar',
      'stub',
    ]);
  });

  it('keeps a dock at least 180 wide, with no cap of its own (req-362)', () => {
    const dock = make();
    dock.setDockWidth('left', 40);
    expect(dock.dockWidth('left')).toBe(180);
    dock.setDockWidth('left', 9000);
    expect(dock.dockWidth('left')).toBe(9000);
  });

  it('openAndExpand opens a closed docked panel', () => {
    const dock = make();
    dock.move('stub', 'bottom', 0);
    dock.move('calendar', 'bottom', 1); // a lone bottom panel could not be closed (board 7e)
    expect(dock.closed('stub')).toBe(true); // closed by default (board 7p)
    dock.openAndExpand('stub');
    expect(dock.closed('stub')).toBe(false);
    expect(dock.sideOf('stub')).toBe('bottom');
  });

  it('reset restores every default', () => {
    const dock = make();
    dock.move('calendar', 'right', 0);
    dock.toggle('files');
    dock.setDockWidth('left', 500);
    dock.reset();
    expect(dock.leftIds()).toEqual([
      'calendar',
      'files',
      'stub',
    ]);
    expect(dock.closed('files')).toBe(false);
    expect(dock.closed('stub')).toBe(true);
    expect(dock.dockWidth('left')).toBe(320);
  });

  it('persists across instances and folds a partial blob onto the defaults', () => {
    const first = make();
    first.move('calendar', 'right', 0);
    first.setDockWidth('right', 400);

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const second = (registerStub(), TestBed.inject(DockService));
    expect(second.rightIds()).toEqual(['calendar', 'outline']);
    expect(second.dockWidth('right')).toBe(400);
  });

  it('ignores a corrupt stored blob', () => {
    localStorage.setItem('drey.dock', '{ not json');
    const dock = make();
    expect(dock.leftIds()).toEqual([
      'calendar',
      'files',
      'stub',
    ]);
  });

  it('re-places a panel missing from a stored blob', () => {
    localStorage.setItem(
      'drey.dock',
      JSON.stringify({ dock: { left: ['calendar', 'files'], right: [] } }),
    );
    const dock = make();
    // stub (left by default) comes back; the right dock stays empty
    // (its default resident, `assistant`, is a plugin widget now).
    expect(dock.leftIds()).toEqual([
      'calendar',
      'files',
      'stub',
    ]);
    expect(dock.rightIds()).toEqual(['outline']);
  });

  describe('a layout stored before the icon strip', () => {
    it('keeps a collapsed panel in its slot, closed', () => {
      localStorage.setItem(
        'drey.dock',
        JSON.stringify({
          dock: { left: ['calendar', 'files', 'stub'], right: [], bottom: [] },
          open: { calendar: true, files: false, stub: true },
          hidden: [],
        }),
      );
      const dock = make();
      expect(dock.leftIds()).toEqual(['calendar', 'files', 'stub']);
      expect(dock.closed('files')).toBe(true);
      expect(dock.closed('stub')).toBe(false);
    });

    it('re-homes a View-menu-hidden widget to its default dock, closed', () => {
      localStorage.setItem(
        'drey.dock',
        JSON.stringify({
          dock: { left: ['calendar', 'stub'], right: [], bottom: [] },
          open: { calendar: true, files: true, stub: true },
          hidden: ['files'],
        }),
      );
      const dock = make();
      expect(dock.leftIds()).toEqual(['calendar', 'files', 'stub']);
      expect(dock.closed('files')).toBe(true);
      // The old list is not written back.
      dock.toggle('files');
      expect(JSON.parse(localStorage.getItem('drey.dock')!).hidden).toBeUndefined();
    });
  });

  describe('reconcileEnabled (Settings -> Widgets)', () => {
    it('drops a disabled widget from its dock', () => {
      const dock = make();
      dock.reconcileEnabled(new Set(['files', 'stub']));
      expect(dock.leftIds()).toEqual(['calendar']);
      expect(dock.sideOf('files')).toBeNull();
      expect(dock.sideOf('stub')).toBeNull();
    });

    it('also drops a disabled widget that was closed', () => {
      const dock = make();
      dock.toggle('files');
      dock.reconcileEnabled(new Set(['files']));
      expect(dock.sideOf('files')).toBeNull();
    });

    it('re-homes a widget that is enabled again and now nowhere', () => {
      const dock = make();
      dock.reconcileEnabled(new Set(['stub']));
      expect(dock.leftIds()).not.toContain('stub');
      dock.reconcileEnabled(new Set());
      expect(dock.leftIds()).toEqual(['calendar', 'files', 'stub']);
    });

    it('is a no-op when nothing is disabled', () => {
      const dock = make();
      const before = JSON.stringify(localStorage.getItem('drey.dock'));
      dock.reconcileEnabled(new Set());
      expect(JSON.stringify(localStorage.getItem('drey.dock'))).toBe(before);
    });
  });

  describe('a widget disabled in the persisted config', () => {
    // Regression: the registry-absorb effect re-placed a disabled widget and
    // the reconcile effect removed it again, forever -- the renderer froze
    // and ate memory on every start once any widget was switched off.
    it('settles instead of ping-ponging between the two effects', () => {
      const setItem = vi.spyOn(Storage.prototype, 'setItem');
      TestBed.configureTestingModule({
        providers: [{ provide: SettingsService, useValue: { widgetsDisabled: () => new Set(['files']) } }],
      });
      const dock = make();
      for (let i = 0; i < 5; i++) {
        TestBed.tick();
      }
      expect(dock.sideOf('files')).toBeNull();
      expect(dock.leftIds()).toEqual(['calendar', 'stub']);
      expect(setItem.mock.calls.length).toBeLessThan(10);
    });
  });

  describe('the active panel (req-163)', () => {
    function frame(dock: DockService, id: string): HTMLElement {
      const el = document.createElement('div');
      el.appendChild(document.createElement('button'));
      document.body.appendChild(el);
      dock.registerPanelEl(id, el);
      return el;
    }

    it('follows pointer and focus inside a panel and clears outside every panel', () => {
      const dock = make();
      const files = frame(dock, 'files');
      const search = frame(dock, 'search');
      const editor = document.createElement('div');
      document.body.appendChild(editor);
      expect(dock.activePanel()).toBeNull();

      files.firstElementChild!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      expect(dock.activePanel()).toBe('files');

      search.firstElementChild!.dispatchEvent(new Event('focusin', { bubbles: true }));
      expect(dock.activePanel()).toBe('search');

      editor.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      expect(dock.activePanel()).toBeNull();

      for (const el of [files, search, editor]) {
        el.remove();
      }
    });

    it('stays when a click in the panel sends the focus to the editor, until he presses or types there (D-316)', () => {
      const dock = make();
      const files = frame(dock, 'files');
      const row = files.firstElementChild!;
      const editor = document.createElement('div');
      document.body.appendChild(editor);
      const fire = (el: Element, type: string): void => void el.dispatchEvent(type === 'keydown' ? new KeyboardEvent(type, { key: 'a', bubbles: true }) : new Event(type, { bubbles: true }));

      fire(row, 'pointerdown');
      fire(editor, 'focusin');
      expect(dock.activePanel()).toBe('files');
      fire(editor, 'keydown');
      expect(dock.activePanel()).toBeNull();

      fire(row, 'pointerdown');
      fire(editor, 'pointerdown');
      expect(dock.activePanel()).toBeNull();

      // The keyboard leaves a panel with its focus.
      fire(row, 'focusin');
      fire(row, 'keydown');
      expect(dock.activePanel()).toBe('files');
      fire(editor, 'focusin');
      expect(dock.activePanel()).toBeNull();

      files.remove();
      editor.remove();
    });
  });
});
