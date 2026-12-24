import { TestBed } from '@angular/core/testing';
import { VIEW_FRAME } from '../../../shared/view-frame';
import { DockService } from './dock.service';
import { NOTES_LAYOUT } from './notes-layout';
import { FRAME_LAYOUT, frameLists, onTheFrame, presetDescription } from './preset-description';
import { WidgetRegistryService } from './widget-registry.service';

describe('a preset read as a description (req-743)', () => {
  it("gives a preset on the frame the frame's own strips and widths, whatever it names besides", () => {
    const work = presetDescription({ frame: true, left: ['stub'], leftW: 500, bottom: [], open: ['stub'], folded: [] });
    expect([work.left?.size, work.right?.size]).toEqual([VIEW_FRAME.leftW, VIEW_FRAME.rightW]);
    expect(onTheFrame(work)).toBe(true);
    expect(frameLists(work)).toEqual({ left: VIEW_FRAME.left, right: VIEW_FRAME.right, bottom: [] });
    // A copy of the frame's lists is not the frame, and neither is a description off it.
    expect(onTheFrame(presetDescription({ ...NOTES_LAYOUT, left: [...(NOTES_LAYOUT.left ?? [])] }))).toBe(false);
    expect(frameLists(presetDescription({ left: ['files'] }))).toBeUndefined();
  });

  it("is the frame's own description for Notes: its two strips, their sizes, what Notes opens and what it folds to a header", () => {
    expect(presetDescription(NOTES_LAYOUT)).toEqual(FRAME_LAYOUT);
    expect(FRAME_LAYOUT).toEqual({
      left: { size: VIEW_FRAME.leftW, panels: VIEW_FRAME.left },
      right: { size: VIEW_FRAME.rightW, panels: VIEW_FRAME.right },
      bottom: { size: 280, panels: [] },
      open: ['calendar', 'files', 'find', 'tasks', 'outline'],
      collapsed: ['outline'],
    });
  });

  it('gives a region the base size the preset leaves out, and leaves out what the preset does not declare', () => {
    expect(presetDescription({ left: ['files'], right: ['stub', 'calendar'], open: ['files'], folded: ['right'] })).toEqual({
      left: { size: 256, panels: ['files'] },
      right: { size: 380, panels: ['stub', 'calendar'] },
      open: ['files'],
      folded: ['right'],
    });
    expect(presetDescription({ bottom: [], bottomH: 103.4 })).toEqual({ bottom: { size: 103.4, panels: [] } });
    expect(presetDescription({ leftW: 300 })).toEqual({ left: { size: 300, panels: [] } });
    expect(presetDescription({ left: ['stub'], collapsed: ['stub'] })).toEqual({ left: { size: 256, panels: ['stub'] }, collapsed: ['stub'] });
    expect(presetDescription({})).toEqual({});
  });

  it("reads a preset's own tabs as one column of the document area", () => {
    expect(presetDescription({ left: ['files'], openTabs: [{ kind: 'k', path: 'k://1' }] })).toEqual({
      left: { size: 256, panels: ['files'] },
      documents: [{ tabs: [{ kind: 'k', path: 'k://1' }] }],
    });
  });
});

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

describe('DockService lays a view out from a description (req-743)', () => {
  /** A closed-by-default left panel, registered before the dock is built. */
  function registerStub(): void {
    registerOutline();
    TestBed.inject(WidgetRegistryService).registerPluginWidget({
      id: 'stub',
      title: 'Stub',
      defaultDock: 'left',
      defaultOpen: false,
      defaultFlex: 150,
      order: 50,
      mount: () => () => undefined,
    });
  }

  beforeEach(() => {
    TestBed.resetTestingModule();
    localStorage.clear();
    TestBed.configureTestingModule({});
    registerStub();
  });

  it("compiles the frame's own description to the layout Notes opens with", () => {
    const dock = TestBed.inject(DockService);

    dock.layOut('mine', FRAME_LAYOUT);
    dock.switchView('mine');

    expect([dock.leftIds(), dock.rightIds(), dock.bottomIds()]).toEqual([['calendar', 'files', 'stub'], ['outline'], []]);
    expect([dock.dockWidth('left'), dock.dockWidth('right'), dock.dockHeight()]).toEqual([320, 360, 280]);
    expect([dock.closed('calendar'), dock.closed('files'), dock.closed('outline'), dock.closed('stub')]).toEqual([false, false, false, true]);
    expect(dock.collapsed('outline')).toBe(true);
  });

  it('opens the panel of its own that a preset on the frame names, after the frame\'s panels, and closes the rest', () => {
    const dock = TestBed.inject(DockService);

    dock.layOut('acme.view', presetDescription({ frame: true, open: ['stub'] }));
    dock.switchView('acme.view');

    expect(dock.leftIds()).toEqual(['calendar', 'files', 'stub']);
    expect([dock.closed('calendar'), dock.closed('files'), dock.closed('outline'), dock.closed('stub')]).toEqual([true, true, true, false]);
  });

  it("lays a view out from a description once: the owner's layout is the truth from then on, a parked view's too", () => {
    const dock = TestBed.inject(DockService);

    dock.layOut('acme.view', { left: { size: 300, panels: ['files'] } });
    dock.switchView('acme.view');
    dock.setDockWidth('left', 420);
    dock.switchView('notes');
    dock.layOut('acme.view', { left: { size: 200, panels: ['calendar'] } });
    dock.switchView('acme.view');

    expect(dock.dockWidth('left')).toBe(420);
    // The panels it names and the others, each in the registry's order; one it does not name is closed.
    expect(dock.idsFor('left')).toEqual(['calendar', 'files', 'stub']);
    expect([dock.closed('files'), dock.closed('calendar'), dock.closed('stub')]).toEqual([false, true, true]);
  });
});
