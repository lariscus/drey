import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import type { LogEntry } from '../../../shared/ipc-api';
import { DockService, WidgetRegistryService } from '../dock';
import { leafIds } from '../panes';
import { PaneService } from '../panes';
import { LogService } from '../services/log.service';
import { SettingsService } from '../services/settings.service';
import { LayoutResolver } from './layout-resolver';
import type { FileOpener, LayoutSource } from './view-layout';

function registerPanel(id: string, dock: 'left' | 'right' | 'bottom' = 'left'): void {
  TestBed.inject(WidgetRegistryService).registerPluginWidget({
    id,
    title: id,
    defaultDock: dock,
    defaultOpen: true,
    defaultFlex: 150,
    order: 50,
    mount: () => () => undefined,
  });
}

/** A plugin view's description as the view API hands it to the resolver (SDK 1.124): exact strips. */
function viewSource(layout: unknown, extra: Partial<Extract<LayoutSource, { kind: 'description' }>> = {}): LayoutSource {
  return { kind: 'description', layout, exact: true, ...extra };
}

describe("a plugin view's layout (req-745): exact strips, and the three forms of a tab", () => {
  let resolver: LayoutResolver;
  let dock: DockService;
  let panes: PaneService;
  const logged: string[] = [];

  beforeEach(() => {
    localStorage.clear();
    logged.length = 0;
    TestBed.configureTestingModule({});
    registerPanel('stub');
    resolver = TestBed.inject(LayoutResolver);
    dock = TestBed.inject(DockService);
    panes = TestBed.inject(PaneService);
    vi.spyOn(TestBed.inject(LogService), 'record').mockImplementation((level: LogEntry['level'], message: string) => {
      logged.push(`${level} ${message}`);
    });
  });

  const allIds = (): string[] => [...dock.leftIds(), ...dock.rightIds(), ...dock.bottomIds()];
  const columns = (): (readonly string[] | undefined)[] => leafIds(panes.root()).map((id) => panes.pane(id)?.tabs);

  it('a strip lists exactly the panels the view names; a region it leaves out holds none, so its toggle has nothing to fold', () => {
    resolver.show('acme.review', viewSource({ left: { size: 320, panels: ['files'] }, right: { size: 360, panels: ['stub'] } }));

    expect(dock.leftIds()).toEqual(['files']);
    expect(dock.rightIds()).toEqual(['stub']);
    expect(dock.bottomIds()).toEqual([]);
    expect([dock.hasLeft(), dock.hasRight(), dock.hasBottom()]).toEqual([true, true, false]);
  });

  it('stays exact over a switch away and back, a reset, and a panel that registers later; the frame and the other views keep every panel', () => {
    const source = viewSource({ left: { size: 320, panels: ['files'] } });
    resolver.show('acme.review', source);
    resolver.show('notes', null);
    expect(allIds()).toContain('stub');
    expect(allIds()).toContain('calendar');

    resolver.show('acme.review', source);
    expect(allIds()).toEqual(['files']);
    registerPanel('late', 'right');
    TestBed.tick();
    expect(allIds()).toEqual(['files']);

    resolver.reset('acme.review', source);
    expect(allIds()).toEqual(['files']);
    resolver.show('notes', null);
    expect(allIds()).toContain('late');
  });

  it('a panel enabled again in Settings comes back to the other views, not into the plugin view', () => {
    const settings = TestBed.inject(SettingsService);
    resolver.show('acme.review', viewSource({ left: { size: 320, panels: ['files'] } }));
    vi.spyOn(settings, 'widgetsDisabled').mockReturnValue(new Set(['calendar']));
    dock.reconcileEnabled(new Set());
    expect(allIds()).toEqual(['files']);
  });

  it('confines a view the dock already holds -- the one left open at the last start -- and lets every panel back in on release', () => {
    resolver.show('acme.review', null);
    expect(allIds()).toContain('stub');
    resolver.confine('acme.review', viewSource({ left: { size: 320, panels: ['files'] } }));
    expect(allIds()).toEqual(['files']);

    resolver.release('acme.review');
    expect(allIds()).toContain('stub');
    expect(allIds()).toContain('calendar');
  });

  it('a refused description confines nothing: the view is laid out as the frame is, with its log line', () => {
    resolver.show('acme.review', viewSource({ left: { size: 320, panels: ['files', 'nope'] } }));

    expect(dock.leftIds()).toEqual(['calendar', 'files', 'stub']);
    expect(logged).toEqual([
      'warn view "acme.review": its layout was refused -- left.panels: "nope" is not a registered panel; the view is laid out as the frame is',
    ]);
  });

  it('a preset is never confined: unnamed panels stay in their default dock, closed (SDK 1.39)', () => {
    resolver.show('crew.work', { kind: 'preset', layout: { left: ['files'] } });
    expect(allIds()).toContain('stub');
  });

  it('opens a vault file as the next neighbour, the next one after it is in; a file that cannot be opened costs a log line', async () => {
    const opened: string[] = [];
    const files: FileOpener = (file) => {
      if (file === 'missing.md') {
        return Promise.resolve(false);
      }
      // As the editor does: the tab lands in the focused pane once the file is read.
      return Promise.resolve().then(() => {
        opened.push(`${file}@${panes.focusedId()}`);
        panes.open(file);
        return true;
      });
    };
    const source = viewSource(
      { documents: [{ tabs: [{ file: 'a.md' }] }, { tabs: [{ file: 'missing.md' }] }, { tabs: [{ file: 'b.md' }] }] },
      { files },
    );
    resolver.show('acme.review', source);
    const opening = resolver.openDocuments('acme.review', source);

    expect(opening).toBeInstanceOf(Promise);
    await opening;
    expect(columns()).toEqual([['a.md'], ['b.md']]);
    expect(opened.map((line) => line.split('@')[0])).toEqual(['a.md', 'b.md']);
    expect(logged).toEqual(['warn view "acme.review": opening file missing.md failed: it could not be opened as a tab']);
  });

  it('a diff tab is reserved and opens nothing; a kind no plugin registers is skipped; both cost a log line, the view shows what it can', () => {
    const opened: string[] = [];
    const source = viewSource(
      {
        documents: [
          { tabs: [{ diff: { repo: 'drey', ref: 'main' } }] },
          { tabs: [{ kind: 'gone', path: 'x' }] },
          { tabs: [{ kind: 'k', path: 'one' }] },
        ],
      },
      {
        opener: (kind, path) => {
          if (kind === 'gone') {
            throw new Error('no document kind "gone" is registered');
          }
          opened.push(path);
          panes.open(path);
        },
      },
    );
    resolver.show('acme.review', source);
    expect(resolver.openDocuments('acme.review', source)).toBeUndefined();

    expect(opened).toEqual(['one']);
    // A document that cannot be opened makes no pane; the declared one leads the band (req-763, req-768).
    expect(columns()).toEqual([['one']]);
    expect(logged).toEqual([
      'warn view "acme.review": opening diff drey main failed: a diff tab is reserved and opens nothing yet',
      'warn view "acme.review": opening gone x failed: no document kind "gone" is registered',
    ]);
  });
});
