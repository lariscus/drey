// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import type { DreyPluginApi, PluginDescriptorForRenderer } from '../../../shared/plugin-api/renderer';
import { PluginCatalogService } from '../services/plugin-catalog.service';
import { I18nService } from '../i18n';
import { KeybindingService } from '../keybindings';
import { WidgetRegistryService } from '../dock';
import { RailService } from '../rail';
import { SettingsCategoryRegistry } from '../settings/settings-registry.service';
import { DocKindRegistry } from './doc-kind-registry.service';
import { EditorExtensionRegistry } from './editor-extension-registry.service';
import { MenuContributionsService } from './menu-contributions.service';
import { PLUGIN_MODULE_LOADER } from './plugin-module-loader';
import { PluginHostService } from './plugin-host.service';
import { StatusItemsService } from './status-items.service';
import { CardRenderersService, ComposerRegistryService, ConversationContextService } from '../conversation';

/**
 * req-606 guard: switching a plugin off in Settings → Panels and plugins takes every
 * renderer contribution away at once -- rail items, panels, settings pages and cards,
 * workspace cards, commands (a system-wide one too), status items, doc kinds, editor
 * extensions, menu items and its stylesheets. Its main side applies on restart
 * (ADR-0044), which the e2e `plugin-disable.spec.ts` covers with the real plugins.
 */

/** A plugin that hangs one of everything into the base registries, the way the shipped ones do. */
function everythingPlugin(id: string): { activate(api: DreyPluginApi): void; deactivate(): void; deactivated: boolean; appVersion: string } {
  const plugin = {
    deactivated: false,
    appVersion: '',
    activate(api: DreyPluginApi): void {
      plugin.appVersion = api.app.appVersion;
      api.ui.registerRailItem({ id: `${id}-rail`, icon: 'layers', label: api.i18n.lookup(id + '.test_rail'), opens: { kind: 'command', commandId: `${id}.open` } });
      api.ui.registerWidget({
        id: `${id}-panel`,
        title: `${id} panel`,
        defaultDock: 'left',
        defaultOpen: true,
        defaultFlex: 1,
        mount: () => () => undefined,
      });
      api.ui.registerSettingsPage({ id: `${id}-page`, label: `${id} page`, hint: '', mount: () => () => undefined });
      api.ui.registerSettingsPage({
        id: `${id}-card`,
        label: `${id} card`,
        hint: '',
        placement: 'plugins',
        mount: () => () => undefined,
      });
      api.ui.registerWorkspaceSettingsCard({ id: `${id}-ws`, label: `${id} workspace card`, mount: () => () => undefined });
      api.commands.register({ id: `${id}.open`, label: `${id} open`, keybinding: 'Mod+Alt+9', run: () => undefined });
      api.commands.register({ id: `${id}.global`, label: `${id} global`, keybinding: 'Mod+Alt+8', global: true, run: () => undefined });
      api.ui.createStatusItem({ text: `${id} status` });
      api.ui.registerDocKind({
        kind: `${id}-doc`,
        serialize: () => null,
        restore: () => undefined,
        mount: () => () => undefined,
      });
      api.editor.registerExtension('document', () => []);
      api.ui.registerMenuContributions([{ menu: 'view', label: `${id} menu`, run: () => undefined }]);
      api.conversations.registerSlashSource({ id: `${id}.slash`, label: `${id} slash`, items: () => [] });
      api.conversations.registerContext({ id: `${id}.context`, label: `${id} context`, gather: () => Promise.resolve([]) });
      api.conversations.registerCardRenderer({ id: `${id}.card`, draw: () => ({ node: document.createElement('div') }) });
    },
    deactivate(): void {
      plugin.deactivated = true;
    },
  };
  return plugin;
}

function descriptor(id: string): PluginDescriptorForRenderer {
  return {
    id,
    name: id,
    version: '1.0.0',
    status: 'active',
    manifest: {
      id,
      name: id,
      version: '1.0.0',
      apiVersion: 1,
      renderer: 'renderer/index.js',
    },
    rendererUrl: `plugin://${id}/renderer/index.js`,
    css: ['renderer/style.css'],
    messages: { [id + '.test_rail']: id + ' rail' },
    builtin: true,
  };
}

/** Every IPC method answers null, every `on…` subscription hands back an unsubscribe. */
function stubDreyApi(descriptors: PluginDescriptorForRenderer[]): void {
  const api = new Proxy(
    {},
    {
      get: (_target, name) => {
        if (name === 'listPlugins') {
          return () => Promise.resolve(descriptors);
        }
        if (name === 'getAppInfo') {
          return () => Promise.resolve({ appVersion: '1.2.3' });
        }
        if (typeof name === 'string' && name.startsWith('on')) {
          return () => () => undefined;
        }
        return () => Promise.resolve(null);
      },
    },
  );
  (window as unknown as { dreyApi: unknown }).dreyApi = api;
}

describe('switching a plugin off (req-606)', () => {
  const ids = ['acme', 'sample'];
  const modules = new Map(ids.map((id) => [id, everythingPlugin(id)]));
  let host: PluginHostService;
  let catalog: PluginCatalogService;

  async function start(plugins: readonly string[]): Promise<void> {
    stubDreyApi(plugins.map(descriptor));
    TestBed.configureTestingModule({
      providers: [
        {
          provide: PLUGIN_MODULE_LOADER,
          useValue: { load: (url: string) => Promise.resolve({ default: modules.get(url.split('/')[2])! }) },
        },
      ],
    });
    host = TestBed.inject(PluginHostService);
    catalog = TestBed.inject(PluginCatalogService);
    await host.loadAll();
  }

  beforeEach(() => start(ids));

  afterEach(() => {
    document.head.querySelectorAll('link[data-drey-plugin]').forEach((link) => link.remove());
  });

  /** What of `id` is still registered anywhere a user could see or reach it. */
  function leftovers(id: string): string[] {
    const found: string[] = [];
    const rail = TestBed.inject(RailService).arranged();
    if ([...rail.visible, ...rail.hidden].some((item) => item.pluginId === id)) found.push('rail item');
    if (TestBed.inject(WidgetRegistryService).widgets().some((w) => w.id === `${id}-panel`)) found.push('panel');
    const settings = TestBed.inject(SettingsCategoryRegistry);
    if (settings.categories().some((c) => c.id === `${id}-page`)) found.push('settings page');
    if (settings.pluginCards().some((c) => c.contrib.id === `${id}-card`)) found.push('settings card');
    if (settings.workspaceCards().some((c) => c.id === `${id}-ws`)) found.push('workspace card');
    const keys = TestBed.inject(KeybindingService);
    if (keys.all().some((c) => c.id.startsWith(`${id}.`))) found.push('command');
    if (keys.globalChords().some((c) => c.id.startsWith(`${id}.`))) found.push('system-wide chord');
    if (TestBed.inject(StatusItemsService).items().some((i) => i.spec.text === `${id} status`)) found.push('status item');
    if (TestBed.inject(DocKindRegistry).get(`${id}-doc`) !== undefined) found.push('doc kind');
    if (TestBed.inject(MenuContributionsService).itemsFor('view').some((m) => m.label === `${id} menu`)) found.push('menu item');
    const composer = TestBed.inject(ComposerRegistryService);
    if (composer.sourceIds().includes(`${id}.slash`)) found.push('slash source');
    if (TestBed.inject(ConversationContextService).has(`${id}.context`)) found.push('context provider');
    if (TestBed.inject(CardRenderersService)
      .get(`${id}.card`, `${id}.target`, id) !== null) found.push('card renderer');
    if ([...document.head.querySelectorAll<HTMLLinkElement>('link[data-drey-plugin]')].some((l) => l.dataset['dreyPlugin'] === id)) {
      found.push('stylesheet');
    }
    return found;
  }

  it('has Search without any plugin, Tags neither', () => {
    expect(TestBed.inject(WidgetRegistryService).widgets().map(({ id }) => id)).toContain('find');
    expect(TestBed.inject(KeybindingService).has('search.open')).toBe(true);
    expect(host.plugins().map(({ id }) => id)).toEqual(ids);
  });

  it('starts with every contribution of both plugins in place', () => {
    for (const id of ids) {
      expect(leftovers(id)).toEqual([
        'rail item',
        'panel',
        'settings page',
        'settings card',
        'workspace card',
        'command',
        'system-wide chord',
        'status item',
        'doc kind',
        'menu item',
        'slash source',
        'context provider',
        'card renderer',
        'stylesheet',
      ]);
    }
  });

  it('tells every plugin the version of Drey before it starts', () => {
    expect(ids.map((id) => modules.get(id)!.appVersion)).toEqual(['1.2.3', '1.2.3']);
  });

  it('leaves nothing of a plugin whose activation failed, its stylesheet included', async () => {
    const broken = everythingPlugin('broken');
    modules.set('broken', { ...broken, activate: (api: DreyPluginApi) => (broken.activate(api), Promise.reject(new Error('no'))) } as never);
    TestBed.resetTestingModule();
    await start(['broken']);

    expect(host.plugins().map((plugin) => plugin.status)).toEqual(['failed']);
    expect(leftovers('broken')).toEqual([]);
  });

  it.each(ids)('leaves nothing of %s behind and keeps the other plugin whole', async (id) => {
    const extensionsBefore = TestBed.inject(EditorExtensionRegistry).revision();
    const i18n = TestBed.inject(I18nService);
    expect(i18n.lookup(id + '.test_rail')).toBe(id + ' rail');
    await catalog.stopPlugin(id);

    expect(leftovers(id)).toEqual([]);
    expect(i18n.has(id + '.test_rail')).toBe(false);
    expect(modules.get(id)!.deactivated).toBe(true);
    expect(TestBed.inject(EditorExtensionRegistry).revision()).toBeGreaterThan(extensionsBefore);
    const other = ids.find((x) => x !== id)!;
    expect(leftovers(other)).toHaveLength(14);
  });

  it('says that a restart is due', async () => {
    expect(catalog.needsRestart('acme', true)).toBe(false);

    await catalog.stopPlugin('acme');

    // Off now, on again: either way the next start is what applies it.
    expect(catalog.needsRestart('acme', false)).toBe(true);
    expect(catalog.needsRestart('acme', true)).toBe(true);
    expect(catalog.needsRestart('sample', true)).toBe(false);
  });
});
