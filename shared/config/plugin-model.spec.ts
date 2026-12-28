import { describe, expect, it } from 'vitest';
import { normalizeAppConfig } from '../app-config';
import { connectionKey } from './connection-key';
import { activeLlm, pluginModelId, pluginModelOf, withoutOvertaken } from './plugin-model';
import { mainSettingsOf, windowSettingsOf } from './plugin-settings';

const PICK = { source: 'crew.claude', model: 'org/sonnet', name: 'Sonnet 5.5 · Claude Code', contextTokens: 200_000 };
const llmOf = (llm: object) => normalizeAppConfig({ llm: { enabled: true, provider: 'openai-compat', baseUrl: 'http://127.0.0.1:1/v1', model: 'qwen', mayReadPrivate: true, apiKeys: { x: 'k' }, pluginModel: PICK, ...llm } }).llm;

describe('the model of a plugin in place of the provider’s', () => {
  it('is kept as chosen, and a broken entry is none', () => {
    expect(llmOf({}).pluginModel).toEqual(PICK);
    expect(llmOf({ pluginModel: { source: 'crew' } }).pluginModel).toBeNull();
    expect(llmOf({ privateSources: ['a', 'a', 3] }).privateSources).toEqual(['a']);
  });

  it('is named once for the window’s lists, whatever its own id holds', () => {
    expect(pluginModelOf(pluginModelId(PICK))).toEqual({ source: PICK.source, model: PICK.model });
    expect(['qwen', 'plugin:crew', 'plugin:/x', 'org/sonnet'].map(pluginModelOf)).toEqual([null, null, null, null]);
  });

  it('takes nothing of the provider’s: no key, no address, and private folders only by its own switch', () => {
    expect(activeLlm(llmOf({}))).toMatchObject({ provider: 'plugin:crew.claude', baseUrl: '', apiKeys: {}, model: 'org/sonnet', modelName: PICK.name, mayReadPrivate: false, contextWindows: { 'org/sonnet': 200_000 } });
    expect(activeLlm(llmOf({ mayReadPrivate: false, privateSources: ['crew.claude'] })).mayReadPrivate).toBe(true);
    expect(activeLlm(llmOf({ pluginModel: null }))).toMatchObject({ provider: 'openai-compat', model: 'qwen', mayReadPrivate: true });
  });

  it('is another connection for a request that is under way', () => {
    const [own, plugin] = [activeLlm(llmOf({ pluginModel: null })), activeLlm(llmOf({}))];
    expect(connectionKey(own)).not.toBe(connectionKey(plugin));
  });

  it('plugins see it with its name, in main and in the window', () => {
    const config = { ...normalizeAppConfig({}), llm: llmOf({}) };
    expect(mainSettingsOf(config).llm).toMatchObject({ provider: 'plugin:crew.claude', model: 'org/sonnet', modelName: PICK.name });
    expect(windowSettingsOf(config).llm).toEqual({ enabled: true, model: 'plugin:crew.claude/org/sonnet', modelName: PICK.name, connection: { provider: config.llm.provider, baseUrl: config.llm.baseUrl } });
  });

  it('goes when he sets another provider, address or model, and stays with every other setting', () => {
    const before = llmOf({});
    for (const change of [{ provider: 'anthropic' }, { baseUrl: 'http://x' }, { model: 'gemma' }] as const) {
      expect(withoutOvertaken(before, { ...before, ...change }).pluginModel).toBeNull();
    }
    expect(withoutOvertaken(before, { ...before, mayReadPrivate: false }).pluginModel).toEqual(PICK);
    expect(withoutOvertaken(before, { ...before, model: 'gemma', pluginModel: { ...PICK, model: 'opus' } }).pluginModel?.model).toBe('opus');
  });
});
