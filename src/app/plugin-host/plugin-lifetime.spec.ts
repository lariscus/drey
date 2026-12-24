// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { PLUGIN_END_LIMIT_MS, PLUGIN_START_LIMIT_MS } from '../../../shared/plugin-lifetime';
import type { DreyPluginApi, PluginDescriptorForRenderer, PluginRendererModule } from '../../../shared/plugin-api/renderer';
import { ConfirmationService } from '../llm';
import { EditorService } from '../services/editor.service';
import { EditTargetService } from '../services/edit-target.service';
import { FileDecorationService } from '../services/file-decoration.service';
import { docKey, type OpenDoc } from '../services/open-doc';
import { OpenDocsStore } from '../services/open-docs.store';
import { WorkspaceStatesService } from '../workspace';
import { PLUGIN_MODULE_LOADER } from './plugin-module-loader';
import { PluginHostService } from './plugin-host.service';
import { StatusItemsService } from './status-items.service';

function descriptor(id: string): PluginDescriptorForRenderer {
  return { id, name: id, version: '1.0.0', status: 'active', manifest: { id, name: id, version: '1.0.0', apiVersion: 1, renderer: 'r.js' }, rendererUrl: `plugin://${id}/r.js`, builtin: true };
}

/** Every IPC method answers null, every `on…` subscription hands back an unsubscribe. */
function stubDreyApi(ids: readonly string[]): void {
  const answers: Record<string, () => unknown> = { listPlugins: () => Promise.resolve(ids.map(descriptor)), getAppInfo: () => Promise.resolve({ appVersion: '1' }) };
  const api = new Proxy({}, { get: (_target, name) => answers[String(name)] ?? (String(name).startsWith('on') ? () => () => undefined : () => Promise.resolve(null)) });
  (window as unknown as { dreyApi: unknown }).dreyApi = api;
}

async function hostOf(modules: Record<string, PluginRendererModule>, load = (id: string): Promise<unknown> => Promise.resolve({ default: modules[id] })): Promise<{ host: PluginHostService; loading: Promise<void> }> {
  stubDreyApi(Object.keys(modules));
  TestBed.configureTestingModule({ providers: [{ provide: PLUGIN_MODULE_LOADER, useValue: { load: (url: string) => load(url.split('/')[2]!) } }] });
  const host = TestBed.inject(PluginHostService);
  return { host, loading: host.loadAll() };
}

const never = (): Promise<void> => new Promise(() => undefined);
const statusTexts = (): string[] => TestBed.inject(StatusItemsService).items().map((item) => item.spec.text);

describe('the life of a window part', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('goes on without a plugin whose start does not end, and shows it as failed', async () => {
    const after = vi.fn();
    const { host, loading } = await hostOf({ a: { activate: never }, b: { activate: after } });
    await vi.advanceTimersByTimeAsync(PLUGIN_START_LIMIT_MS);
    await loading;
    expect(host.plugins().map(({ id, status }) => [id, status])).toEqual([['a', 'failed'], ['b', 'active']]);
    expect(host.plugins()[0]!.error).toContain('did not end within 30 seconds');
    expect(after).toHaveBeenCalledTimes(1);
  });

  it('shows what a plugin reports of the workspaces, until the plugin ends', async () => {
    const { host, loading } = await hostOf({ a: { activate: (api) => api.ui.reportWorkspaceStates({ w: { waiting: '1 question' } }) } });
    await loading;
    const states = TestBed.inject(WorkspaceStatesService);
    expect(states.of('w').waiting).toEqual(['1 question']);
    await host.deactivate('a');
    expect(states.of('w').waiting).toBeNull();
  });

  it('goes on without a plugin whose code does not load to an end', async () => {
    const b: PluginRendererModule = { activate: vi.fn() };
    const { host, loading } = await hostOf({ a: { activate: vi.fn() }, b }, (id) => (id === 'a' ? never() : Promise.resolve({ default: b })));
    await vi.advanceTimersByTimeAsync(PLUGIN_START_LIMIT_MS);
    await loading;
    expect(host.plugins().map((plugin) => plugin.status)).toEqual(['failed', 'active']);
  });

  it('has one limit for the code and the start together, and counts no wait for another plugin', async () => {
    const after = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
    const slow: PluginRendererModule = { activate: () => after(15_000) };
    const quick: PluginRendererModule = { activate: () => after(15_000) };
    const { host, loading } = await hostOf({ slow, quick }, async (id) => {
      if (id === 'slow') await after(20_000);
      return { default: id === 'slow' ? slow : quick };
    });
    await vi.advanceTimersByTimeAsync(PLUGIN_START_LIMIT_MS + 15_000);
    await loading;
    expect(host.plugins().map(({ id, status }) => [id, status])).toEqual([['slow', 'failed'], ['quick', 'active']]);
    expect(host.plugins()[0]!.error).toContain('did not end within 30 seconds');
  });

  it('takes back what a start that ended too late registers, and ends the plugin', async () => {
    let goOn: () => void = () => undefined;
    const deactivate = vi.fn();
    const late: PluginRendererModule = {
      activate: async (api) => {
        api.ui.createStatusItem({ text: 'before' });
        await new Promise<void>((resolve) => (goOn = resolve));
        api.ui.createStatusItem({ text: 'after' });
        api.ui.setFileDecorations('v', [{ path: 'a.md' }] as never);
      },
      deactivate,
    };
    const { loading } = await hostOf({ late });
    const decorate = vi.spyOn(TestBed.inject(FileDecorationService), 'set');
    await vi.advanceTimersByTimeAsync(PLUGIN_START_LIMIT_MS);
    await loading;
    expect(statusTexts()).toEqual([]);
    expect(deactivate).not.toHaveBeenCalled();
    goOn();
    await vi.advanceTimersByTimeAsync(0);
    expect(statusTexts()).toEqual([]);
    expect(decorate).not.toHaveBeenCalled();
    expect(deactivate).toHaveBeenCalledTimes(1);
  });

  it('ends all plugins at the same time and waits for a stuck one only a short while', async () => {
    const ended = vi.fn();
    const { host, loading } = await hostOf({ a: { activate: vi.fn(), deactivate: never }, b: { activate: vi.fn(), deactivate: ended } });
    await loading;
    let over = false;
    const ending = host.deactivateAll().then(() => (over = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(over).toBe(false);
    await vi.advanceTimersByTimeAsync(PLUGIN_END_LIMIT_MS);
    await ending;
  });
});

describe('the documents a plugin sees', () => {
  let api: DreyPluginApi;
  let store: OpenDocsStore;

  const open = (vaultId: string, text: string): OpenDoc => {
    const doc = { vaultId, path: 'a.md', key: docKey(vaultId, 'a.md'), name: 'a.md', kind: 'text', savedContent: text, bufferContent: text, viewMode: 'edit', eol: '\n', modifiedMs: 1, existsOnDisk: true } as unknown as OpenDoc;
    store.add(doc);
    return doc;
  };

  beforeEach(async () => {
    const { loading } = await hostOf({ p: { activate: (given) => void (api = given) } });
    await loading;
    store = TestBed.inject(OpenDocsStore);
  });

  it('closes, rewrites and anchors on the tab of the vault it names', async () => {
    const first = open('v1', 'one');
    const second = open('v2', 'two');
    const editor = TestBed.inject(EditorService);
    const rewrite = vi.spyOn(editor, 'applyRewrite').mockResolvedValue(true);
    const openFile = vi.spyOn(editor, 'openFile').mockResolvedValue();
    void api.documents.open('b.md', undefined, { split: 'right', beside: 'a.md', besideVaultId: 'v2' });
    expect(openFile).toHaveBeenCalledWith('b.md', undefined, expect.objectContaining({ beside: second.key }));

    vi.spyOn(TestBed.inject(ConfirmationService), 'request').mockResolvedValue(true);
    const asked = api.documents.requestRewrite({ path: 'a.md', vaultId: 'v1', before: 'one', after: '1', title: 't', previewStyle: 'localized' });
    expect(await asked).toBe('written');
    expect(rewrite).toHaveBeenCalledWith(first.key, '1', { before: 'one' });

    expect(await api.documents.close('a.md', { vaultId: 'v2' })).toBe(true);
    expect(store.docs().map((doc) => doc.key)).toEqual([first.key]);
    expect(await api.documents.close('a.md', { vaultId: 'v2' })).toBe(false);
  });

  it('cannot ask for the extra column of "open beside": that is the owner\'s own gesture', () => {
    const editor = TestBed.inject(EditorService);
    const openFile = vi.spyOn(editor, 'openFile').mockResolvedValue();
    const openFileAt = vi.spyOn(editor, 'openFileAt').mockResolvedValue();
    const smuggled = { split: 'right', besideAsked: true } as { split: 'right' };
    void api.documents.open('b.md', undefined, smuggled);
    void api.documents.open('b.md', 3, smuggled);
    expect(openFile.mock.calls[0]?.[2]).not.toHaveProperty('besideAsked');
    expect(openFileAt.mock.calls[0]?.[3]).not.toHaveProperty('besideAsked');
  });

  it('names no selection where only the caret stands, and says where that is', () => {
    open('v1', 'some text');
    const view = new EditorView({ state: EditorState.create({ doc: 'some text', selection: { anchor: 5 } }) });
    TestBed.inject(EditTargetService).register(view);
    expect(api.documents.active()).toMatchObject({ selection: null, caret: 5 });
    view.dispatch({ selection: { anchor: 0, head: 4 } });
    expect(api.documents.active()).toMatchObject({ selection: { from: 0, to: 4, text: 'some' }, caret: 4 });
    view.destroy();
  });
});
