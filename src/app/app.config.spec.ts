import { TestBed } from '@angular/core/testing';
import type { DreyApi, WorkspaceState } from '../../shared/ipc-api';
import { appConfig } from './app.config';
import { DockService } from './dock';
import { PluginHostService } from './plugin-host';

describe('the start of the window', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    localStorage.clear();
  });

  it('reads no layout before the open workspace is known, then the one of that workspace', async () => {
    localStorage.setItem('drey.dock', JSON.stringify({ active: 'notes', frame: 99, views: { notes: { leftW: 300 } } }));
    localStorage.setItem('drey.dock:a', JSON.stringify({ active: 'notes', frame: 99, views: { notes: { leftW: 410 } } }));
    let answer = (_state: WorkspaceState): void => undefined;
    // The plugin host brings most services along; no other call of theirs is answered.
    const calls: Record<string, unknown> = { getWorkspaces: () => new Promise((resolve) => (answer = resolve)) };
    window.dreyApi = new Proxy(calls, { get: (all, name: string) => all[name] ?? (() => new Promise(() => undefined)) }) as unknown as DreyApi;
    const read = vi.spyOn(Storage.prototype, 'getItem');
    const layoutsRead = (): string[] => read.mock.calls.map(([key]) => key).filter((key) => /^drey\.(dock|views)/.test(key));

    TestBed.configureTestingModule({ providers: appConfig.providers });
    const plugins = vi.spyOn(PluginHostService.prototype, 'loadAll').mockResolvedValue(undefined);
    TestBed.tick();
    await Promise.resolve();
    expect(layoutsRead()).toEqual([]);
    expect(plugins).not.toHaveBeenCalled();

    answer({ enabled: true, workspaces: [], activeId: 'a', newWorkspacesIn: '' });
    await vi.waitFor(() => expect(plugins).toHaveBeenCalledOnce());
    expect(layoutsRead()).toContain('drey.dock:a');
    expect(TestBed.inject(DockService).dockWidth('left')).toBe(410);
    vi.restoreAllMocks();
  });
});
