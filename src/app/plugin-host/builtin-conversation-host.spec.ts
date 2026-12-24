// @vitest-environment jsdom
import { TestBed } from '@angular/core/testing';
import type { PluginDescriptorForRenderer } from '../../../shared/plugin-api/renderer';
import { WidgetRegistryService } from '../dock';
import { PluginCatalogService } from '../services/plugin-catalog.service';
import { PLUGIN_MODULE_LOADER } from './plugin-module-loader';
import { PluginHostService } from './plugin-host.service';

/**
 * req-945 B2: the base's conversation host always runs, under the panel id `assistant` every stored layout and "open
 * Pia's chat" names — with the Assistant on, off, or not installed.
 */

function descriptor(id: string, status: PluginDescriptorForRenderer['status'] = 'active'): PluginDescriptorForRenderer {
  return {
    id,
    name: id,
    version: '1.0.0',
    status,
    manifest: { id, name: id, version: '1.0.0', apiVersion: 1, renderer: 'renderer/index.js' },
    rendererUrl: `plugin://${id}/renderer/index.js`,
    builtin: true,
  };
}

function stubDreyApi(descriptors: PluginDescriptorForRenderer[]): void {
  const api = new Proxy(
    {},
    {
      get: (_target, name) => {
        if (name === 'listPlugins') {
          return () => Promise.resolve(descriptors);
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

async function start(descriptors: PluginDescriptorForRenderer[]): Promise<{ panels: () => string[]; catalog: PluginCatalogService; host: PluginHostService }> {
  stubDreyApi(descriptors);
  TestBed.configureTestingModule({
    providers: [{ provide: PLUGIN_MODULE_LOADER, useValue: { load: () => Promise.resolve({ default: { activate: () => undefined } }) } }],
  });
  const host = TestBed.inject(PluginHostService);
  await host.loadAll();
  const registry = TestBed.inject(WidgetRegistryService);
  const panels = (): string[] => registry.widgets().filter((widget) => widget.id === 'assistant').map((widget) => widget.id);
  return { panels, catalog: TestBed.inject(PluginCatalogService), host };
}

describe('the base conversation host is the one panel (req-945 B2)', () => {
  it('is there with the Assistant on, switched off at start, and not installed', async () => {
    for (const assistant of [[descriptor('assistant')], [descriptor('assistant', 'disabled')], []]) {
      expect((await start([...assistant, descriptor('tickets')])).panels()).toEqual(['assistant']);
      TestBed.resetTestingModule();
    }
  });

  it('stays when the Assistant is switched off now; it leaves with the rest at shutdown', async () => {
    const { panels, catalog, host } = await start([descriptor('assistant'), descriptor('tickets')]);
    await catalog.stopPlugin('assistant');
    expect(panels()).toEqual(['assistant']);
    await host.deactivateAll();
    expect(panels()).toEqual([]);
  });
});
