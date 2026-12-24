import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ToolSpec } from '../../../shared/llm';
import { installFakeFetch, jsonReply, streamReply, textReply, type FakeFetch } from '../../testing/fake-fetch';
import type { ConnectionSource } from '../llm-client';
import { LlmDebugLog } from '../llm-debug-log';
import { DIALECTS } from './dialects.testing';

vi.mock('electron', () => ({ app: { getPath: () => '' }, safeStorage: {} }));

/**
 * Where a call goes is decided once, when it starts: the model it names (else Settings'), the address and the key. The
 * read point judged the call on exactly that (`electron/access/request-route.ts`), so nothing of it is read again.
 */
const SETTINGS = { enabled: true, baseUrl: 'http://trusted.test', apiKey: 'key-1', model: 'trusted' };
const TOOL: ToolSpec = { name: 'vault_read', description: 'Reads', parameters: { type: 'object', properties: {} } };

let fake: FakeFetch | null = null;
afterEach(() => {
  fake?.restore();
  fake = null;
});

describe.each(DIALECTS)('where a call of $name goes', ({ make, text, end, body }) => {
  const stream = (): Response => streamReply([text('hi') + end()]);
  const reply = (): Response => jsonReply(body('hi'));
  const client = (llm: typeof SETTINGS = { ...SETTINGS }) => {
    const debug = new LlmDebugLog();
    return { debug, llm, client: make({ get: () => ({ llm }) } as unknown as ConnectionSource, debug) };
  };
  const models = (): unknown[] => fake!.requests.map((request) => request.body?.['model']);

  it('is the model the call names, streamed or not, with tools or without, in the body and in the log', async () => {
    fake = installFakeFetch([stream(), reply(), stream()]);
    const made = client({ ...SETTINGS, model: 'other:cloud' });
    await made.client.chat([{ role: 'user', content: 'a' }], { model: 'trusted', onDelta: () => undefined });
    await made.client.chat([{ role: 'user', content: 'a' }], { model: 'trusted' });
    await made.client.chat([{ role: 'user', content: 'a' }], { model: 'trusted', onDelta: () => undefined, tools: [TOOL], onToolCall: async () => '' });
    expect(models()).toEqual(['trusted', 'trusted', 'trusted']);
    expect(made.debug.all().map((entry) => (JSON.parse(entry.body!) as { model: string }).model)).toEqual(['trusted', 'trusted', 'trusted']);
  });

  it('takes a blank name as none, as the read point does', async () => {
    fake = installFakeFetch([stream()]);
    await client().client.chat([{ role: 'user', content: 'a' }], { model: ' ', onDelta: () => undefined });
    expect(models()).toEqual(['trusted']);
  });

  it('stays what it was when Settings change between two requests of one round', async () => {
    const made = client();
    fake = installFakeFetch([textReply('temperature is not supported, nor a stream', 400), textReply('no stream', 400), reply()]);
    const real = globalThis.fetch;
    globalThis.fetch = (async (...args: Parameters<typeof fetch>) => {
      const answer = await real(...args);
      Object.assign(made.llm, { baseUrl: 'http://elsewhere.test', apiKey: 'key-2', model: 'other:cloud' });
      return answer;
    }) as typeof fetch;
    await made.client.chat([{ role: 'user', content: 'a' }], { temperature: 0.2, onDelta: () => undefined, tools: [TOOL], onToolCall: async () => '' }).catch(() => null);
    expect(fake.requests.length).toBeGreaterThan(1);
    expect(new Set(models())).toEqual(new Set(['trusted']));
    expect(fake.requests.every((request) => request.url.startsWith('http://trusted.test/'))).toBe(true);
    expect(JSON.stringify(fake.requests.map((request) => request.headers))).not.toContain('key-2');
  });
});
