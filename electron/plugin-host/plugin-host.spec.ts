import { GivenTexts } from '../../shared/vault-tools';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { PLUGIN_API_VERSION, type SectionSearchProvider, type TaskQueryProvider } from '../../shared/plugin-api';
import { ConversationTools } from '../conversation';
import { PluginMcpTools } from '../mcp';
import { assistantVaultOptions, PluginHost, type PluginHostDeps } from './plugin-host';
import { ModelSources } from '../plugin-models';

vi.mock('electron', () => ({ app: { getVersion: () => '1.0.0', getPath: () => '' }, webContents: { fromId: () => undefined } }));

/**
 * What a plugin call may do with the vault tools (ADR-0071): the scope it
 * names bounds reading and writing, the vault group's rule decides about
 * changes, and the app's own folders stay out.
 */
describe('assistantVaultOptions', () => {
  it('carries the scope, the write rule and the assistant as origin', () => {
    expect(assistantVaultOptions(['docs'], 'confirm')).toEqual({
      scope: ['docs'],
      write: 'confirm',
      origin: 'assistant',
      protectAppFolders: true,
      denyList: true,
      suggest: expect.objectContaining({ author: 'Assistant' }),
      given: expect.any(GivenTexts),
    });
  });

  it('leaves the scope open when the caller names none', () => {
    expect(assistantVaultOptions(undefined, 'off')).toEqual({
      write: 'off',
      origin: 'assistant',
      protectAppFolders: true,
      denyList: true,
      suggest: expect.objectContaining({ author: 'Assistant' }),
      given: expect.any(GivenTexts),
    });
  });
});

describe('the query seams hold one provider', () => {
  const host = () => {
    const log = vi.fn();
    const deps = { userRoot: 'unused', vaultManager: {}, getMainWindow: () => null, pluginsFor: () => ({}), log } as unknown as PluginHostDeps;
    return { host: new PluginHost(deps), log };
  };

  it('refuses and logs a second section search; the first answers until it lets go', () => {
    const { host: h, log } = host();
    const first = { id: 1 } as unknown as SectionSearchProvider;
    const second = { id: 2 } as unknown as SectionSearchProvider;
    const release = h.search.registerSectionSearch(first, 'tags');
    const releaseSecond = h.search.registerSectionSearch(second, 'other');
    expect(h.getSectionSearchProvider()).toBe(first);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('"other"'), 'warn');
    releaseSecond();
    expect(h.getSectionSearchProvider()).toBe(first);
    release();
    h.search.registerSectionSearch(second, 'other');
    expect(h.getSectionSearchProvider()).toBe(second);
  });

  it('has the tags and their automatic colors while no plugin says how tags look', () => {
    const { host: h } = host();
    h.search.registerSectionSearch({ vocabulary: () => [{ tag: 'home', count: 1 }] } as unknown as SectionSearchProvider, 'search');
    expect(h.search.tagStyles()).toEqual({ prefixes: [] });
    const styles = { prefixes: [], roles: [] };
    const release = h.search.registerTagStyles(() => styles, 'tags');
    expect(h.search.tagStyles()).toBe(styles);
    release();
    expect(h.search.tagStyles()).toEqual({ prefixes: [] });
  });

  it('starts a part of the base before the plugins, and lists it as none', async () => {
    const started = vi.fn();
    const deps = { userRoot: 'unused', builtinRoot: 'unused', extraRoot: null, ownsUserData: false, appConfig: { get: () => ({ plugins: { disabled: [], enabled: [] } }) }, vaultManager: {}, getMainWindow: () => null, pluginsFor: () => ({}), log: () => undefined, baseParts: [{ manifest: { id: 'search', name: 'Search', version: '1.0.0', apiVersion: 1 }, module: { activate: (ctx: { pluginId: string }) => started(ctx.pluginId) } }] };
    const h = new PluginHost(deps as unknown as PluginHostDeps);
    await h.discoverAndActivate();
    expect(started).toHaveBeenCalledWith('search');
    expect(h.listForRenderer()).toEqual([]);
  });

  it('refuses and logs a second task query', () => {
    const { host: h, log } = host();
    const first = { id: 1 } as unknown as TaskQueryProvider;
    h.tasks.registerTaskQuery(first, 'tasks');
    h.tasks.registerTaskQuery({ id: 2 } as unknown as TaskQueryProvider, 'other');
    expect(h.getTaskQueryProvider()).toBe(first);
    expect(log).toHaveBeenCalledTimes(1);
  });
});

describe('drey.config', () => {
  it('a window saves over a value it missed only after it has read it, whatever another window has read', async () => {
    const userRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-held-config-'));
    const file = path.join(userRoot, 'tags', 'config.json');
    fs.mkdirSync(file, { recursive: true }); // a folder in its place: there, and not readable
    const host = new PluginHost({ userRoot, log: () => undefined } as unknown as PluginHostDeps);
    const get = (windowId: number): Promise<unknown> => host.handleInvoke({ pluginId: 'tags', method: 'drey.config.get', payload: { key: 'roles' } }, windowId);
    const set = (value: unknown, windowId: number): Promise<unknown> =>
      host.handleInvoke({ pluginId: 'tags', method: 'drey.config.set', payload: { key: 'roles', value } }, windowId);
    try {
      expect(await get(1)).toBeUndefined();
      fs.rmdirSync(file);
      fs.writeFileSync(file, '{"roles":["person"]}');
      expect(await get(2)).toEqual(['person']);
      await expect(set([], 1)).rejects.toThrow('read it again');
      expect(await get(1)).toEqual(['person']);
      await set(['person', 'topic'], 1);
      expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual({ roles: ['person', 'topic'] });
    } finally {
      fs.rmSync(userRoot, { recursive: true, force: true });
    }
  });
});

describe('drey.llm.chooseModel', () => {
  const chooser = (modelSources?: ModelSources) => {
    const config = { now: { llm: { enabled: true, model: 'a', mayReadPrivate: false }, daily: { dir: 'daily' } } };
    const patch = vi.fn((part: object) => void (config.now = { ...config.now, ...part }));
    const host = new PluginHost({ userRoot: os.tmpdir(), appConfig: { get: () => config.now, patch }, modelSources, log: () => undefined } as unknown as PluginHostDeps);
    const choose = (model: unknown): Promise<unknown> => host.handleInvoke({ pluginId: 'assistant', method: 'drey.llm.chooseModel', payload: { model } }, 1);
    return { config, patch, choose };
  };

  it('changes the model alone, and keeps a change of another setting made at the same time', async () => {
    const { config, choose } = chooser();
    const chosen = choose('b');
    config.now = { ...config.now, llm: { ...config.now.llm, mayReadPrivate: true } };
    await chosen;
    expect(config.now).toEqual({ llm: { enabled: true, model: 'b', mayReadPrivate: true, pluginModel: null }, daily: { dir: 'daily' } });
    await choose(null);
    expect(config.now.llm.model).toBeNull();
  });

  it('takes a model a plugin brings beside the provider’s own, which stays as it is; one that is not there is refused', async () => {
    const sources = new ModelSources(() => undefined);
    sources.register('demo', { id: 'demo', name: 'Demo', leavesComputer: true, models: () => [{ id: 'm', name: 'M 1', tools: true, pictures: true, pdfs: true, efforts: [] }], answer: async function* () { /* never asked */ } });
    const { config, choose } = chooser(sources);
    await choose('plugin:demo/m');
    expect(config.now.llm).toMatchObject({ model: 'a', pluginModel: { source: 'demo', model: 'm', name: 'M 1 · Demo' } });
    await expect(choose('plugin:demo/gone')).rejects.toThrow();
    await choose('b');
    expect(config.now.llm).toMatchObject({ model: 'b', pluginModel: null });
  });

  it('refuses what is no model', async () => {
    const { patch, choose } = chooser();
    for (const model of [undefined, 3, ' ']) {
      await expect(choose(model)).rejects.toThrow('a model is its id');
    }
    expect(patch).not.toHaveBeenCalled();
  });
});

describe('the tools a plugin puts on the MCP server leave with it', () => {
  const activated = async (after: string): Promise<{ host: PluginHost; mcpTools: PluginMcpTools }> => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-plugin-host-'));
    try {
      const dir = path.join(root, 'plugins', 'tooly');
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'plugin.json'), JSON.stringify({ id: 'tooly', name: 'Tooly', version: '1.0.0', apiVersion: PLUGIN_API_VERSION.major, main: 'main.cjs' }));
      const tools = `{ group: 'tooly.tools', writes: false, mcp: true, specs: () => [{ name: 'tooly_do', description: 'd', parameters: { type: 'object', properties: {} } }], call: async () => '' }`;
      fs.writeFileSync(path.join(dir, 'main.cjs'), `exports.default = { activate(ctx) { ctx.tools.register(${tools}); ${after} } };`);
      const mcpTools = new PluginMcpTools(() => undefined);
      const clearPlugin = (): void => undefined;
      const host = new PluginHost({
        builtinRoot: path.join(root, 'plugins'),
        userRoot: path.join(root, 'user'),
        extraRoot: null,
        appConfig: { get: () => ({ plugins: { disabled: [], enabled: [] } }) },
        vaultManager: {},
        mcpTools,
        conversationTools: new ConversationTools(() => undefined),
        managedVaults: { clearPlugin },
        documentRoutes: { clearPlugin },
        getMainWindow: () => null, pluginsFor: () => ({}),
        log: () => undefined,
      } as unknown as PluginHostDeps);
      await host.discoverAndActivate();
      return { host, mcpTools };
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  };

  it('when its activation fails after it registered them', async () => {
    const { host, mcpTools } = await activated(`throw new Error('no');`);
    expect(host.listForRenderer().map((plugin) => plugin.status)).toEqual(['failed']);
    expect(mcpTools.list()).toEqual([]);
  });

  it('when it is deactivated', async () => {
    const { host, mcpTools } = await activated('');
    expect(mcpTools.has('tooly_do')).toBe(true);
    await host.deactivateAll();
    expect(mcpTools.has('tooly_do')).toBe(false);
  });
});
