import { TestBed } from '@angular/core/testing';
import type { DreyApi, NoteSaveRequest } from '../../../shared/ipc-api';
import { PagerService, PaneService } from '../panes';
import { PANEL_DOC_KIND, panelTabKey } from '../../../shared/panel-tab-key';
import { docKey } from './open-doc';
import { FileOpenerRegistry } from './file-opener-registry.service';
import { EditorService } from './editor.service';

/** The document area of a 1600 px window: rail 44, both default docks and their seams taken off. */
const BOTH_PANELS = 874;
const NO_PANELS = 1556;

describe('open beside: the explicit request for a second column', () => {
  let editor: EditorService;
  let pager: PagerService;
  let panes: PaneService;

  beforeEach(() => {
    window.dreyApi = {
      readVaultFile: (path: string) => Promise.resolve({ content: path, modifiedMs: 1 }),
    } as Partial<DreyApi> as DreyApi;
    TestBed.configureTestingModule({});
    editor = TestBed.inject(EditorService);
    pager = TestBed.inject(PagerService);
    panes = TestBed.inject(PaneService);
    pager.setAreaWidth(BOTH_PANELS);
  });

  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  const key = (name: string): string => docKey(null, name);
  const shown = (): (string | null)[] =>
    pager.current().slots().map((id) => (id === null ? null : (panes.pane(id)?.active ?? null)));
  const caret = (): string | null => panes.focusedPane()?.active ?? null;
  const open = (name: string): Promise<void> =>
    editor.openFile(name, undefined, { keepFocused: true });
  const beside = (name: string): Promise<void> =>
    editor.openFile(name, undefined, { split: 'right', besideAsked: true });
  const pluginSplit = (name: string): Promise<void> =>
    editor.openFile(name, undefined, { split: 'right' });

  it('shows both at 1600 px with both panels, the caret in the opened one', async () => {
    await open('a.md');
    await beside('b.md');
    expect(shown()).toEqual([key('a.md'), key('b.md')]);
    expect(caret()).toBe(key('b.md'));
    expect(pager.current().frameKey()).toBe(panes.focusedId());
    expect([pager.current().sliderShown(), pager.current().maxColumns()]).toEqual([true, 2]);
  });

  it("a plugin's tab opened behind leaves the caret and what is shown where they are", async () => {
    editor.addPluginDoc('browser', 'browser://assistant-1', 'Fares', { behind: true });
    expect(caret()).toBe('browser://assistant-1'); // over an empty area it is in front
    await open('a.md');
    editor.addPluginDoc('browser', 'browser://assistant-2', 'Times', { behind: true });
    expect(caret()).toBe(key('a.md'));
    expect(shown()).toEqual([key('a.md')]);
    expect(panes.focusedPane()?.tabs).toContain('browser://assistant-2');
  });

  it('a tab opened normally makes no narrow column', async () => {
    await open('a.md');
    await open('b.md');
    pager.current().setColumns(pager.current().maxColumns());
    expect([pager.count(), pager.current().sliderShown()]).toEqual([1, false]);
  });

  it('under two columns of 420 px the note opens as a tab', async () => {
    pager.setAreaWidth(840);
    await open('a.md');
    await beside('b.md');
    expect(shown()).toEqual([key('b.md')]);
    pager.setAreaWidth(BOTH_PANELS);
    expect(pager.count()).toBe(1);
  });

  it('a note already open and out of view comes beside', async () => {
    await open('a.md');
    await open('b.md');
    await beside('a.md');
    expect(shown()).toEqual([key('b.md'), key('a.md')]);
    expect(caret()).toBe(key('a.md'));
  });

  it('adds one column to what is shown, as far as 420 px allow', async () => {
    pager.setAreaWidth(NO_PANELS);
    await open('a.md');
    await open('b.md');
    expect(pager.count()).toBe(2);
    await beside('c.md');
    expect(pager.count()).toBe(3);
  });

  it('the slider goes back to one and leaves the kept wish alone', async () => {
    await open('a.md');
    await beside('b.md');
    pager.current().setColumns(1);
    expect([pager.count(), pager.current().sliderShown(), panes.wanted()]).toEqual([1, false, null]);
    pager.setAreaWidth(2300);
    expect(pager.count()).toBe(2);
  });

  it('a narrower window shows one column, a wider one the pair again', async () => {
    await open('a.md');
    await beside('b.md');
    pager.setAreaWidth(700);
    expect(pager.count()).toBe(1);
    pager.setAreaWidth(BOTH_PANELS);
    expect(pager.count()).toBe(2);
  });

  it('closing the document of one column ends it, though others are open', async () => {
    await open('x.md');
    await open('a.md');
    await beside('b.md');
    await editor.closeTab(key('b.md'));
    expect(pager.count()).toBe(1);
  });

  it('a number of columns set with the slider stays when a document in one of them is closed', async () => {
    pager.setAreaWidth(1700); // two readable columns, four of 420 px
    for (const name of ['a.md', 'b.md', 'c.md', 'd.md']) {
      await open(name);
    }
    pager.current().setColumns(3);
    await editor.closeTab(key('d.md'));
    expect(pager.count()).toBe(3);
  });

  it('closing a tab out of view leaves the pair', async () => {
    await open('x.md');
    await open('a.md');
    await beside('b.md');
    await editor.closeTab(key('x.md'));
    expect(pager.count()).toBe(2);
  });

  it("closing a panel's tab in one column leaves the pair he asked for", async () => {
    await open('a.md');
    await beside('b.md');
    editor.addPluginDoc(PANEL_DOC_KIND, panelTabKey('orders'), 'Orders', { split: 'right' });
    expect(shown()).toContain(panelTabKey('orders'));
    await editor.closeTab(panelTabKey('orders'), { silent: true });
    expect(panes.beside()).toBe(2);
    expect(shown()).toEqual([key('a.md'), key('b.md')]);
  });

  it('one document left ends it, however it left: the next one opened normally stands alone', async () => {
    await open('a.md');
    await beside('b.md');
    panes.closeEverywhere(key('b.md'));
    await open('c.md');
    expect(pager.count()).toBe(1);
  });

  it('a replaced tab leaves the pair', async () => {
    await open('x.md');
    await open('a.md');
    await beside('b.md');
    await editor.openFile('c.md');
    expect(pager.count()).toBe(2);
    expect(caret()).toBe(key('c.md'));
  });

  it("a plugin's split open asks for no column, neither for a new tab nor for an open one", async () => {
    await open('a.md');
    await pluginSplit('b.md');
    expect(shown()).toEqual([key('b.md')]);
    await pluginSplit('a.md');
    expect([pager.count(), panes.beside()]).toEqual([1, null]);
  });

  it("beside a pair he asked for, a plugin's split open lands in the two columns and adds none", async () => {
    await open('a.md');
    await beside('b.md');
    await pluginSplit('c.md');
    expect([pager.count(), panes.beside()]).toEqual([2, 2]);
    expect(shown()).toEqual([key('b.md'), key('c.md')]);
  });

  it('a file a plugin opens in its own tab (draw.io) comes beside too', async () => {
    TestBed.inject(FileOpenerRegistry).register({
      extensions: ['.drawio'],
      open: (path) => editor.addPluginDoc('drawio', `drawio://${path}`, path),
    });
    await open('a.md');
    await beside('plan.drawio');
    expect(shown()).toEqual([key('a.md'), 'drawio://plan.drawio']);
    expect(caret()).toBe('drawio://plan.drawio');
  });

  it('"Save as" inside a pair keeps the pair', async () => {
    Object.assign(window.dreyApi!, {
      pickSavePath: () => Promise.resolve('c.md'),
      readVaultFileIfPresent: () => Promise.resolve(null),
      saveNote: (request: NoteSaveRequest) =>
        Promise.resolve({ path: request.path, content: request.body, modifiedMs: 2 }),
    });
    await open('a.md');
    await beside('b.md');
    expect(await editor.saveAs(key('b.md'))).toBe(key('c.md'));
    expect([pager.count(), panes.beside()]).toEqual([2, 2]);
    expect(shown()).toContain(key('c.md'));
  });

  it('with an area to the right the file opens there, by his gesture and by a plugin; one open already is shown where it stands', async () => {
    const rows = (): (string | null)[][] => panes.areas().map(({ band }) => band.map((id) => panes.pane(id)!.active));
    await open('a.md');
    await open('b.md');
    pager.divideRight();
    panes.open(key('a.md'));
    await beside('c.md');
    expect(rows()).toEqual([[key('a.md')], [key('b.md'), key('c.md')]]);
    panes.open(key('a.md'));
    await pluginSplit('d.md');
    expect(rows()).toEqual([[key('a.md')], [key('b.md'), key('c.md'), key('d.md')]]);
    await beside('a.md');
    expect(rows()).toHaveLength(2);
    expect(caret()).toBe(key('a.md'));
    expect(pager.areas().map((area) => area.count())).toEqual([1, 1]);
  });

  it('"Save as" of the only tab of an area keeps the area; its last tab closed takes it away', async () => {
    Object.assign(window.dreyApi!, {
      pickSavePath: () => Promise.resolve('c.md'),
      readVaultFileIfPresent: () => Promise.resolve(null),
      saveNote: (request: NoteSaveRequest) =>
        Promise.resolve({ path: request.path, content: request.body, modifiedMs: 2 }),
    });
    const rows = (): (string | null)[][] => panes.areas().map(({ band }) => band.map((id) => panes.pane(id)!.active));
    await open('a.md');
    await open('b.md');
    pager.divideRight();
    await editor.saveAs(key('b.md'));
    expect(rows()).toEqual([[key('a.md')], [key('c.md')]]);
    await editor.closeTab(key('c.md'));
    expect(rows()).toEqual([[key('a.md')]]);
    expect(caret()).toBe(key('a.md'));
  });

  it('is kept with the layout of the view, like the slider wish', async () => {
    await open('a.md');
    await beside('b.md');
    const snapshot = panes.snapshot();
    expect(snapshot.beside).toBe(2);
    panes.setBeside(null);
    panes.restore(snapshot, () => true);
    expect(pager.count()).toBe(2);
  });
});
