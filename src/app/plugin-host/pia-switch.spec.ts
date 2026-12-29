// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import { normalizeAppConfig, type AppConfig } from '../../../shared/app-config';
import { withConfigChange, type ConfigChange } from '../../../shared/config/config-change';
import type { DreyPluginApi, PluginDescriptorForRenderer } from '../../../shared/plugin-api/renderer';
import { CONVERSATION_PANEL } from '../conversation';
import { WidgetRegistryService } from '../dock';
import { KeybindingService } from '../keybindings';
import { PluginCatalogService } from '../services/plugin-catalog.service';
import { SettingsService } from '../services/settings.service';
import { PLUGIN_MODULE_LOADER } from './plugin-module-loader';
import { PluginHostService } from './plugin-host.service';

/** The window's half of Pia's switch: the panel and all her part registered leave and come back while Drey runs. */
describe('Pia’s switch in the window', () => {
  let disk: AppConfig;
  let did: string[];
  let settings: SettingsService;

  const descriptor = (id: string): PluginDescriptorForRenderer => ({
    id, name: id, version: '1.0.0', builtin: true, rendererUrl: `plugin://${id}/renderer/index.js`, css: ['style.css'],
    status: disk.plugins.disabled.includes(id) ? 'disabled' : 'active',
    manifest: { id, name: id, version: '1.0.0', apiVersion: 1, renderer: 'renderer/index.js' },
  });
  const part = (id: string) => ({
    activate: (api: DreyPluginApi) => {
      did.push(`${id} on`);
      api.commands.register({ id: `${id}.ask`, label: `Ask ${id}`, run: () => undefined });
    },
    deactivate: () => void did.push(`${id} off`),
  });
  const calls = {
    listPlugins: () => Promise.resolve(['assistant', 'tasks'].map(descriptor)),
    getAppInfo: () => Promise.resolve({ appVersion: '1.2.3' }),
    getConfig: () => Promise.resolve(structuredClone(disk)),
    changeConfig: (change: ConfigChange) => {
      disk = normalizeAppConfig(withConfigChange(disk, change));
      return Promise.resolve(structuredClone(disk));
    },
  };

  async function start(disabled: string[]): Promise<void> {
    did = [];
    disk = normalizeAppConfig({ plugins: { disabled } });
    (window as unknown as { dreyApi: unknown }).dreyApi = new Proxy(calls, {
      get: (known, name) => known[name as keyof typeof calls] ?? (String(name).startsWith('on') ? () => () => undefined : () => Promise.resolve(null)),
    });
    TestBed.configureTestingModule({ providers: [{ provide: PLUGIN_MODULE_LOADER, useValue: { load: (url: string) => Promise.resolve({ default: part(url.split('/')[2]!) }) } }] });
    settings = TestBed.inject(SettingsService);
    await settings.load();
    settings.openScreen();
    await TestBed.inject(PluginHostService).loadAll();
  }

  async function press(on: boolean): Promise<void> {
    settings.setPluginEnabled('assistant', on, false);
    await settings.flush();
    TestBed.tick();
    await TestBed.inject(PluginHostService).piaSettled();
  }

  const there = (): unknown => ({
    panel: TestBed.inject(WidgetRegistryService).widgets().some(({ id }) => id === CONVERSATION_PANEL),
    asks: ['assistant.ask', 'tasks.ask'].filter((id) => TestBed.inject(KeybindingService).has(id)),
    styles: document.head.querySelectorAll('link[data-drey-plugin="assistant"]').length,
  });

  afterEach(() => document.head.querySelectorAll('link[data-drey-plugin]').forEach((link) => link.remove()));

  it('takes the panel and her part away at once and brings them back, with no restart', async () => {
    await start([]);
    expect(there()).toEqual({ panel: true, asks: ['assistant.ask', 'tasks.ask'], styles: 1 });
    await press(false);
    expect(there()).toEqual({ panel: false, asks: ['tasks.ask'], styles: 0 });
    expect(TestBed.inject(PluginCatalogService).needsRestart('assistant', false)).toBe(false);
    await press(true);
    expect(there()).toEqual({ panel: true, asks: ['assistant.ask', 'tasks.ask'], styles: 1 });
    expect(did).toEqual(['assistant on', 'tasks on', 'assistant off', 'assistant on']);
  });

  it('starts without her, and she comes when she is switched on', async () => {
    await start(['assistant']);
    expect(there()).toEqual({ panel: false, asks: ['tasks.ask'], styles: 0 });
    await press(true);
    expect(there()).toEqual({ panel: true, asks: ['assistant.ask', 'tasks.ask'], styles: 1 });
  });
});
