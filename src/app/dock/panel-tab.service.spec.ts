import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { DocKindRegistry } from '../plugin-host';
import { PaneService } from '../panes';
import { EditorService } from '../services/editor.service';
import { DockService } from './dock.service';
import { PANEL_DOC_KIND, panelTabKey } from '../../../shared/panel-tab-key';
import { PanelTabService } from './panel-tab.service';
import { WidgetRegistryService } from './widget-registry.service';

interface FakeDoc {
  readonly key: string;
  readonly path: string;
  readonly kind: string;
  name: string;
}

/** An editor that keeps its tabs in the real `PaneService`, so the dock sees the band as the app does. */
function fakeEditor(panes: () => PaneService): Partial<EditorService> & { docs: ReturnType<typeof signal<FakeDoc[]>> } {
  const docs = signal<FakeDoc[]>([]);
  return {
    docs,
    openDocs: docs as unknown as EditorService['openDocs'],
    addPluginDoc: (kind: string, key: string, name: string) => {
      if (!docs().some((d) => d.key === key)) {
        docs.update((list) => [...list, { key, path: key, kind, name }]);
      }
      panes().open(key);
    },
    closeTab: async (key: string) => {
      docs.update((list) => list.filter((d) => d.key !== key));
      panes().closeInActiveView(key);
      return true;
    },
    renameDoc: (key: string, name: string) => docs.update((list) => list.map((d) => (d.key === key ? { ...d, name } : d))),
  };
}

describe('PanelTabService: a panel opens as a tab (req-853)', () => {
  let editor: ReturnType<typeof fakeEditor>;
  let title: string | null;

  beforeEach(() => {
    localStorage.clear();
    title = null;
    editor = fakeEditor(() => TestBed.inject(PaneService));
    TestBed.configureTestingModule({ providers: [{ provide: EditorService, useValue: editor }] });
    const registry = TestBed.inject(WidgetRegistryService);
    registry.registerPluginWidget({
      id: 'chat',
      title: 'Pia',
      icon: 'sparkles',
      defaultDock: 'right',
      defaultOpen: true,
      defaultFlex: 100,
      tabView: true,
      tabTitle: () => title,
      mount: () => () => undefined,
    });
    registry.registerPluginWidget({
      id: 'outline-like',
      title: 'Outline',
      defaultDock: 'right',
      defaultOpen: true,
      defaultFlex: 100,
      mount: () => () => undefined,
    });
  });

  const service = (): PanelTabService => TestBed.inject(PanelTabService);
  const dock = (): DockService => TestBed.inject(DockService);
  const panes = (): PaneService => TestBed.inject(PaneService);
  const tabs = (): string[] => panes().paneIds().flatMap((id) => panes().pane(id)?.tabs ?? []);

  it('offers the tab only to a panel that declares it', () => {
    dock().openAndExpand('outline-like');
    expect(service().canOpenAsTab('chat')).toBe(true);
    expect(service().canOpenAsTab('outline-like')).toBe(false);
    service().openAsTab('outline-like');
    expect(tabs()).toEqual([]);
    expect(dock().shown('outline-like')).toBe(true);
  });

  it('stands the panel on the band and draws it closed in its dock: one place at a time', () => {
    dock().openAndExpand('chat');
    expect(dock().shown('chat')).toBe(true);
    service().openAsTab('chat');
    expect(tabs()).toEqual([panelTabKey('chat')]);
    expect(dock().onBand('chat')).toBe(true);
    expect(dock().closed('chat')).toBe(true);
    expect(dock().shown('chat')).toBe(false);
    expect(dock().sideOf('chat')).toBe('right');
  });

  it('folds the side dock away when its last open panel goes out as a tab', () => {
    dock().openAndExpand('chat');
    dock().openAndExpand('outline-like');
    dock().toggle('outline-like');
    expect(dock().sideFolded('right')).toBe(false);
    service().openAsTab('chat');
    expect(dock().sideFolded('right')).toBe(true);
  });

  it('the strip icon brings the tab forward instead of opening the panel a second time', () => {
    service().openAsTab('chat');
    panes().open('daily/2026-12-11.md');
    dock().toggle('chat');
    expect(panes().focusedPane()?.active).toBe(panelTabKey('chat')); // in view: the caret goes to it, nothing moves (D-216)
    expect(dock().closed('chat')).toBe(true);
    dock().openAndExpand('chat');
    expect(dock().onBand('chat')).toBe(true);
    expect(dock().shown('chat')).toBe(false);
  });

  it('Back to the dock closes the tab and opens the panel in its dock again', async () => {
    service().openAsTab('chat');
    await service().backToDock('chat');
    expect(tabs()).toEqual([]);
    expect(dock().onBand('chat')).toBe(false);
    expect(dock().shown('chat')).toBe(true);
  });

  it('Close closes the tab; the panel waits behind its strip icon', async () => {
    service().openAsTab('chat');
    await service().close('chat');
    expect(dock().onBand('chat')).toBe(false);
    expect(dock().closed('chat')).toBe(true);
    dock().toggle('chat');
    expect(dock().shown('chat')).toBe(true);
  });

  it('names the tab by the panel until it names a title, then follows the title', () => {
    service().openAsTab('chat');
    TestBed.tick();
    expect(editor.docs()[0].name).toBe('Pia');
    title = 'What is open this week?';
    TestBed.inject(WidgetRegistryService).bumpStatusTick();
    TestBed.tick();
    expect(editor.docs()[0].name).toBe('What is open this week?');
    title = null;
    TestBed.inject(WidgetRegistryService).bumpStatusTick();
    TestBed.tick();
    expect(editor.docs()[0].name).toBe('Pia');
  });

  it('registers the base kind: no payload, restored by its key, the panel glyph on the tab', () => {
    service();
    const kinds = TestBed.inject(DocKindRegistry);
    const kind = kinds.get(PANEL_DOC_KIND)!;
    expect(kind.serialize(panelTabKey('chat'))).toBeNull();
    expect(kind.statusText?.(panelTabKey('chat'))).toBe('Pia');
    expect(kinds.glyphFor(PANEL_DOC_KIND, panelTabKey('chat'))).toBe('sparkles');
    kind.restore(panelTabKey('chat'), null);
    expect(tabs()).toEqual([panelTabKey('chat')]);
    expect(dock().onBand('chat')).toBe(true);
  });
});
