import { withConfigChange, type ConfigChange } from '../../../shared/config/config-change';
import { TestBed } from '@angular/core/testing';
import { normalizeAppConfig, type AppConfig } from '../../../shared/app-config';
import type { DreyApi } from '../../../shared/ipc-api';
import { SettingsService } from './settings.service';

/** The window's settings beside another writer in main (a model chosen in the composer, the budgets, an import). */
describe('SettingsService beside another writer', () => {
  let stored: AppConfig;
  let service: SettingsService;
  let pushed: () => void;

  const inMain = (change: (config: AppConfig) => void): void => {
    stored = structuredClone(stored);
    change(stored);
    pushed();
  };

  beforeEach(async () => {
    vi.useFakeTimers();
    pushed = () => undefined;
    stored = normalizeAppConfig({ llm: { model: 'old' }, tools: { servers: [{ id: 's', name: 'S', enabled: true, approval: 'ask', transport: { kind: 'http', url: 'https://x/mcp', headers: {} } }] } });
    window.dreyApi = {
      getConfig: () => Promise.resolve(structuredClone(stored)),
      // As AppConfigStore does it: the one change, onto what is stored now.
      changeConfig: (change: ConfigChange) => Promise.resolve(structuredClone((stored = normalizeAppConfig(withConfigChange(stored, structuredClone(change)))))),
      onConfigChanged: (listener: () => void) => ((pushed = listener), () => undefined),
    } as unknown as DreyApi;
    service = TestBed.inject(SettingsService);
    await service.load();
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (window as { dreyApi?: unknown }).dreyApi;
  });

  it.each([
    ['the zoom', () => service.setAppearanceZoom(1.25), () => stored.appearance.zoom, 1.25],
    ['the link question', () => service.setUpdateLinksOnRename('never'), () => stored.vault.updateLinksOnRename, 'never'],
    ['Always allow', () => service.allowToolSourceImmediate('s'), () => stored.tools.servers[0]?.approval, 'allow'],
  ])('%s leaves a model chosen meanwhile alone', async (_name, write, value, wanted) => {
    pushed = () => undefined; // not even a push has come yet
    const quiet = structuredClone(stored);
    quiet.llm.model = 'new';
    stored = quiet;
    await write();
    await vi.advanceTimersByTimeAsync(1000);
    expect(value()).toBe(wanted);
    expect(stored.llm.model).toBe('new');
  });

  it('takes a change of main into the settings and a draft nobody edited', async () => {
    inMain((config) => (config.llm.model = 'new'));
    await vi.advanceTimersByTimeAsync(0);
    expect([service.config()?.llm.model, service.draft()?.llm.model, service.isDirty()]).toEqual(['new', 'new', false]);
  });

  it('saves the edited fields alone, also when main changed the same section', async () => {
    service.patchLlm({ maxOutputTokens: 4096 });
    inMain((config) => (config.llm.model = 'new'));
    await vi.advanceTimersByTimeAsync(1000);
    expect(stored.llm).toMatchObject({ model: 'new', maxOutputTokens: 4096 });
    expect(service.isDirty()).toBe(false);
  });
});
