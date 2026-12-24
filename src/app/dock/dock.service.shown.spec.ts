import { TestBed } from '@angular/core/testing';
import { DockService } from './dock.service';

/** D-184: a panel's toggle and what is on screen stay in step, the bottom dock's only panel included. */
describe('DockService shown / toggle (D-184)', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({});
  });

  const make = (): DockService => TestBed.inject(DockService);

  /** A second start: a fresh service over what the first one stored. */
  function restart(): DockService {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    return make();
  }

  it('a panel is shown while it is open in a dock that is drawn', () => {
    const dock = make();
    expect(dock.shown('files')).toBe(true);
    dock.toggle('files');
    expect(dock.shown('files')).toBe(false);
    dock.toggle('files');
    expect(dock.shown('files')).toBe(true);
  });

  it('an open panel in a folded dock is not shown, and its toggle shows it', () => {
    const dock = make();
    dock.toggleSide('left');
    expect(dock.closed('files')).toBe(false);
    expect(dock.shown('files')).toBe(false);
    dock.toggle('files');
    expect(dock.sideFolded('left')).toBe(false);
    expect(dock.shown('files')).toBe(true);
  });

  it('the toggle hides the only panel of the bottom dock, which has no strip to close into, and shows it again', () => {
    const dock = make();
    dock.move('calendar', 'bottom', 0);
    expect(dock.soloBottom('calendar')).toBe(true);
    expect(dock.shown('calendar')).toBe(true);

    dock.toggle('calendar');
    expect(dock.shown('calendar')).toBe(false);
    expect(dock.sideFolded('bottom')).toBe(true);
    expect(dock.bottomOpen()).toBe(false);

    dock.toggle('calendar');
    expect(dock.shown('calendar')).toBe(true);
    expect(dock.sideFolded('bottom')).toBe(false);
    expect(dock.bottomOpen()).toBe(true);
  });

  it('showing the only panel of the bottom dock unfolds it from its header', () => {
    const dock = make();
    dock.move('calendar', 'bottom', 0);
    dock.toggleCollapsed('calendar');
    dock.toggle('calendar');
    dock.toggle('calendar');
    expect(dock.shown('calendar')).toBe(true);
    expect(dock.collapsed('calendar')).toBe(false);
  });

  it('a hidden only panel of the bottom dock is still hidden after a restart, and the toggle brings it back', () => {
    const first = make();
    first.move('calendar', 'bottom', 0);
    first.toggle('calendar');

    const dock = restart();
    expect(dock.bottomIds()).toEqual(['calendar']);
    expect(dock.shown('calendar')).toBe(false);
    dock.toggle('calendar');
    expect(dock.shown('calendar')).toBe(true);
  });

  it('a layout stored with the only bottom panel flagged closed draws it, says so, and hides it on one toggle', () => {
    // What the old toggle left behind: the flag flipped, the panel still drawn.
    const first = make();
    first.move('calendar', 'bottom', 0);
    const saved = JSON.parse(localStorage.getItem('drey.dock')!) as { views: Record<string, { open: Record<string, boolean> }> };
    saved.views['notes']!.open['calendar'] = false;
    localStorage.setItem('drey.dock', JSON.stringify(saved));

    const dock = restart();
    expect(dock.closed('calendar')).toBe(false);
    expect(dock.shown('calendar')).toBe(true);
    dock.toggle('calendar');
    expect(dock.shown('calendar')).toBe(false);
    dock.toggle('calendar');
    expect(dock.shown('calendar')).toBe(true);
    // A second panel brings the strip back: the panel shown before it is open in it.
    dock.move('files', 'bottom', 1);
    expect(dock.closed('calendar')).toBe(false);
  });

  it('the title bar button and a panel toggle agree on a one-panel bottom dock', () => {
    const dock = make();
    dock.move('calendar', 'bottom', 0);
    dock.toggleBottom();
    expect(dock.shown('calendar')).toBe(false);
    dock.toggle('calendar');
    expect(dock.bottomOpen()).toBe(true);
    dock.toggle('calendar');
    expect(dock.bottomOpen()).toBe(false);
  });
});
