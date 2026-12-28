import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_CONFIG } from '../../shared/config/defaults';
import { LlmRouter, type LlmClient } from '../llm';
import { ModelSources, PluginModelClient } from './index';
import { capabilitiesOf } from './model-sources';
import { MODEL, says, sourceOf } from './program-double.spec-support';

vi.mock('electron', () => ({ app: { getPath: () => '' }, safeStorage: {} }));

const quiet = async function* () { yield* says('x'); };

describe('the models plugins register', () => {
  it('takes an id of the plugin once, and says why it takes no other', () => {
    const log: string[] = [];
    const sources = new ModelSources((message) => void log.push(message));
    const off = sources.register('demo', sourceOf(quiet));
    sources.register('demo', sourceOf(quiet));
    sources.register('demo', sourceOf(quiet, { id: 'other' }));
    sources.register('demo', sourceOf(quiet, { id: 'demo/x' }));
    sources.register('demo', sourceOf(quiet, { id: 'demo.second' }));
    expect(sources.list().map(({ id }) => id)).toEqual(['demo', 'demo.second']);
    expect(log).toHaveLength(3);
    off();
    expect(sources.list().map(({ id }) => id)).toEqual(['demo.second']);
  });

  it('lists what each can do, keeps an unavailable one, and shows the chosen one while its plugin is off', () => {
    const sources = new ModelSources(() => undefined);
    const off = sources.register('demo', sourceOf(quiet, { models: () => [{ ...MODEL, account: 'me' }, { ...MODEL, id: 'n', name: 'N 1', pdfs: 'too old', unavailable: 'Not signed in.' }] }));
    const picked = sources.pickOf({ source: 'demo', model: 'm' })!;
    expect(sources.rows(picked)).toEqual([
      { id: 'plugin:demo/m', name: 'M 1 · Demo', account: 'me', cannot: {} },
      { id: 'plugin:demo/n', name: 'N 1 · Demo', unavailable: 'Not signed in.', cannot: { pdfs: 'too old' } },
    ]);
    off();
    expect(sources.rows(picked)).toEqual([{ id: 'plugin:demo/m', name: 'M 1 · Demo', unavailable: expect.stringContaining('M 1 · Demo'), cannot: {} }]);
    expect(sources.rows(null)).toEqual([]);
  });

  it('a list that throws takes nothing else down, and a change is passed on until the source goes', () => {
    const log: string[] = [];
    const sources = new ModelSources((message) => void log.push(message));
    let tell: () => void = () => undefined;
    const heard = vi.fn();
    sources.onChange(heard);
    const off = sources.register('demo', sourceOf(quiet, { models: () => { throw new Error('broken'); }, onChange: (changed) => ((tell = changed), () => (tell = () => undefined)) }));
    sources.register('demo', sourceOf(quiet, { id: 'demo.b' }));
    expect(sources.rows(null).map(({ id }) => id)).toEqual(['plugin:demo.b/m']);
    expect(log[0]).toContain('broken');
    tell();
    expect(heard).toHaveBeenCalledTimes(3);
    off();
    tell();
    expect(heard).toHaveBeenCalledTimes(4);
  });

  it('says to every caller what the model takes', () => {
    expect(capabilitiesOf({ ...MODEL, pdfs: 'no', efforts: ['high', 'low'] })).toEqual({ tools: true, streaming: true, sessions: false, modelListing: false, imageAttachments: true, effort: 'default', efforts: ['low', 'high'] });
    expect(capabilitiesOf({ ...MODEL, efforts: 'none' })).toMatchObject({ pdfAttachments: true, noEffort: 'none' });
    expect(capabilitiesOf(null)).toMatchObject({ tools: false, imageAttachments: false });
  });

  it('answers in place of the provider while it is chosen; the provider still lists its own models', async () => {
    const llm = { ...DEFAULT_APP_CONFIG.llm, enabled: true, pluginModel: { source: 'demo', model: 'm', name: 'M 1 · Demo' } };
    const config = { get: () => ({ ...DEFAULT_APP_CONFIG, llm }) };
    const sources = new ModelSources(() => undefined);
    sources.register('demo', sourceOf(quiet));
    const provider = { id: llm.provider, listModels: async () => ['qwen'], chat: async () => ({ text: 'provider' }) } as unknown as LlmClient;
    const router = new LlmRouter(config as never, new Map([[llm.provider, provider]]), new PluginModelClient(config, sources));
    expect(router.id).toBe('plugin:demo');
    expect((await router.chat([{ role: 'user', content: 'a' }])).text).toBe('x');
    expect(await router.listModels()).toEqual(['qwen']);
    llm.pluginModel = null as never;
    expect((await router.chat([{ role: 'user', content: 'a' }])).text).toBe('provider');
  });
});
