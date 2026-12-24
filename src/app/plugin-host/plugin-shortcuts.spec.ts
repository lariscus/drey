// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import type { DreyPluginApi, PluginDescriptorForRenderer } from '../../../shared/plugin-api/renderer';
import { KeybindingService } from '../keybindings';
import { PluginHostService } from './plugin-host.service';
import { PLUGIN_MODULE_LOADER } from './plugin-module-loader';

/** What a plugin prints as the shortcut of a command, once the owner has changed it. */
describe('commands.shortcut', () => {
  const PLUGIN = { id: 'acme', name: 'acme', version: '1.0.0', status: 'active', manifest: { id: 'acme', name: 'acme', version: '1.0.0', apiVersion: 1, renderer: 'index.js' }, rendererUrl: 'plugin://acme/index.js', css: [], messages: {}, builtin: true } as unknown as PluginDescriptorForRenderer;

  afterEach(() => delete (window as { dreyApi?: unknown }).dreyApi);

  it('is the one the owner chose, and the plugin hears of the change', async () => {
    const answer = (name: string): unknown => (name.startsWith('on') ? () => undefined : Promise.resolve(name === 'listPlugins' ? [PLUGIN] : name === 'getAppInfo' ? { appVersion: '1.2.3' } : null));
    (window as { dreyApi?: unknown }).dreyApi = new Proxy({}, { get: (_target, name) => () => answer(String(name)) });
    const shown: string[] = [];
    const activate = (api: DreyPluginApi): void => {
      api.commands.register({ id: 'acme.open', label: 'Open', keybinding: 'Mod+Alt+9', run: () => undefined });
      api.commands.onShortcutsChange(() => shown.push(api.commands.shortcut('acme.open')));
    };
    TestBed.configureTestingModule({ providers: [{ provide: PLUGIN_MODULE_LOADER, useValue: { load: () => Promise.resolve({ default: { activate } }) } }] });
    await TestBed.inject(PluginHostService).loadAll();
    TestBed.tick();
    expect(shown.at(-1)).toBe('Ctrl Alt 9');
    TestBed.inject(KeybindingService).setOverrides({ 'acme.open': 'Mod+Shift+K' });
    TestBed.tick();
    expect(shown.at(-1)).toBe('Ctrl Shift K');
    TestBed.inject(KeybindingService).setOverrides({ 'acme.open': null });
    TestBed.tick();
    expect(shown.at(-1)).toBe('');
  });
});
