import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import type { DreyApi } from '../../shared/ipc-api';
import { App } from './app';
import { SessionService } from './session';
import { EditorService } from './services/editor.service';
import { SettingsService } from './services/settings.service';
import { VaultService } from './vault';

/** The start of the window while the main folder of the open workspace is missing. */
describe('App: the start without the main folder', () => {
  afterEach(() => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    delete document.documentElement.dataset['startup'];
    localStorage.clear();
  });

  it('brings the session back all the same, so that what is typed gets its copy, and makes no daily note', async () => {
    delete (window as { dreyApi?: unknown }).dreyApi;
    const backups = new Map<string, string>();
    await TestBed.configureTestingModule({ imports: [App] }).compileComponents();
    const vault = TestBed.inject(VaultService);
    const editor = TestBed.inject(EditorService);
    const daily = vi.spyOn(editor, 'openDailyNote').mockResolvedValue(undefined);
    const settings = TestBed.inject(SettingsService);
    Object.assign(settings, { loaded: signal(true), dailyOpenOnStartup: signal(true) });
    const session = TestBed.inject(SessionService);
    TestBed.createComponent(App);
    window.dreyApi = {
      setUiZoomFactor: () => Promise.resolve(),
      writeSessionBackup: (id: string, text: string) => Promise.resolve(void backups.set(id, text)),
      listSessionBackups: () => Promise.resolve([...backups.keys()]),
    } as Partial<DreyApi> as DreyApi;
    vault.vaults.set([{ id: 'm', name: 'm', path: 'E:/m', exists: false, active: false }]);
    vault.registryLoaded.set(true);
    TestBed.tick();
    await vi.waitFor(() => expect(document.documentElement.dataset['startup']).toBe('ready'));

    editor.openScratch('untitled.md', 'typed meanwhile');
    expect(await session.flushNow()).toBe(true);
    expect([...backups.values()]).toEqual(['typed meanwhile']);
    expect(daily).not.toHaveBeenCalled();
  });
});
