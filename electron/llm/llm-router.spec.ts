import { afterEach, describe, expect, it, vi } from 'vitest';
import { normalizeAppConfig, type AppConfig, type LlmEndpoint } from '../../shared/app-config';
import { keyName } from '../../shared/config/key-address';
import type { AppConfigStore } from '../app-config';
import { installFakeFetch, jsonReply, type FakeFetch } from '../testing/fake-fetch';
import { LlmDebugLog, LlmRouter, buildClients } from './index';

vi.mock('electron', () => ({ app: { getPath: () => '' }, safeStorage: {} }));

/** Invented keys, one per provider at `http://own.test`; every request goes to a scripted `fetch`. */
const KEYS = { lmstudio: 'key-lmstudio', openrouter: 'key-openrouter', anthropic: 'key-anthropic', 'zai-glm': 'key-zai' } as const;

const STORED = Object.fromEntries(Object.entries(KEYS).map(([provider, key]) => [keyName(provider, 'http://own.test'), key]));

let fake: FakeFetch | null = null;
afterEach(() => {
  fake?.restore();
  fake = null;
});

function app(llm: Partial<AppConfig['llm']>) {
  const config = normalizeAppConfig({ llm: { enabled: true, model: 'm', apiKeys: STORED, ...llm } });
  const debug = new LlmDebugLog();
  const store = { get: () => config } as unknown as AppConfigStore;
  return { config, debug, router: new LlmRouter(store, buildClients(store, debug)) };
}

/** Everything a request carried, as text. */
const sent = (): string => JSON.stringify(fake!.requests);
const others = (own: string): string[] => Object.values(KEYS).filter((key) => key !== own);

describe('the key a request carries', () => {
  it.each(Object.entries(KEYS))('of %s is its own, in a chat, the model list and the test, and never one of the others', async (provider, key) => {
    const answer = { data: [], choices: [{ message: { content: 'hi' } }], content: [{ type: 'text', text: 'hi' }] };
    fake = installFakeFetch([jsonReply(answer), jsonReply(answer), jsonReply(answer)]);
    const { router, debug } = app({ provider: provider as keyof typeof KEYS, baseUrl: 'http://own.test' });
    await router.chat([{ role: 'user', content: 'a' }]);
    await router.listModels();
    await router.testConnection();
    expect(fake.requests).toHaveLength(3);
    expect(fake.requests.every((request) => JSON.stringify(request).includes(key))).toBe(true);
    for (const other of others(key)) {
      expect(sent()).not.toContain(other);
    }
    for (const any of Object.values(KEYS)) {
      expect(JSON.stringify(debug.all())).not.toContain(any);
    }
  });

  it.each([
    ['another host', 'http://other.test'],
    ['https in place of http', 'https://own.test'],
    ['another port', 'http://own.test:8080'],
    ['another path', 'http://own.test/v1'],
    ['a longer host', 'http://own.test.evil.test'],
  ])('is not sent to %s, in a chat, the model list and the test', async (_what, baseUrl) => {
    for (const provider of Object.keys(KEYS) as (keyof typeof KEYS)[]) {
      const { router } = app({ provider, baseUrl });
      fake?.restore();
      fake = installFakeFetch([jsonReply({ data: [] }), jsonReply({ data: [] }), jsonReply({ data: [] })]);
      await router.chat([{ role: 'user', content: 'a' }]).catch(() => undefined);
      await router.listModels().catch(() => undefined);
      await router.testConnection();
      expect(sent()).not.toContain('key-');
    }
  });

  it('is sent to the same address in another spelling', async () => {
    fake = installFakeFetch([jsonReply({ data: [] })]);
    await app({ provider: 'openrouter', baseUrl: 'HTTP://Own.TEST:80/' }).router.listModels();
    expect(sent()).toContain(KEYS.openrouter);
  });

  it('of a provider without one is none', async () => {
    fake = installFakeFetch([jsonReply({ data: [] })]);
    const { router } = app({ provider: 'openai-compat', baseUrl: 'http://own.test' });
    await router.listModels();
    expect(sent()).not.toContain('key-');
  });

  it('an unsaved connection is asked in the dialect of its own provider, not of the saved one', async () => {
    fake = installFakeFetch([jsonReply({ data: [] })]);
    const { router } = app({ provider: 'anthropic', baseUrl: 'http://saved.test' });
    const typed: LlmEndpoint = { provider: 'openrouter', baseUrl: 'http://typed.test', apiKey: 'key-typed' };
    await router.listModels(typed);
    expect(fake.requests[0].url).toBe('http://typed.test/models');
    expect(sent()).toContain('key-typed');
    expect(sent()).not.toContain(KEYS.anthropic);
  });
});
