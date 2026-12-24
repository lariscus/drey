import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ToolSpec } from '../../../shared/llm';
import { installFakeFetch, jsonReply, streamReply, type FakeFetch } from '../../testing/fake-fetch';
import type { LlmChatOptions } from '../llm-client';
import { clientOf, DIALECTS } from './dialects.testing';

vi.mock('electron', () => ({ app: { getPath: () => '' }, safeStorage: {} }));

/** A streamed answer that breaks after its HTTP 200 fails like any other; one the output limit cut says so. */
const TOOL: ToolSpec = { name: 'vault_read', description: 'Reads', parameters: { type: 'object', properties: {} } };
const ASK = [{ role: 'user' as const, content: 'a' }];

let fake: FakeFetch | null = null;
afterEach(() => {
  fake?.restore();
  fake = null;
});

describe.each(DIALECTS)('a streamed answer of $name', (dialect) => {
  const roads: readonly (readonly [string, LlmChatOptions])[] = [
    ['without tools', {}],
    ['with tools', { tools: [TOOL], onToolCall: async () => 'text' }],
  ];

  describe.each(roads)('%s', (_name, options) => {
    /** The answer to `pieces`, and what was shown of it. */
    const ask = async (pieces: readonly string[]) => {
      fake = installFakeFetch([streamReply(pieces)]);
      const shown: string[] = [];
      const { client, debug } = clientOf(dialect);
      const outcome = await client.chat(ASK, { ...options, onDelta: (delta) => shown.push(delta) }).then(
        (result) => ({ result, error: null }),
        (error: unknown) => ({ result: null, error }),
      );
      return { ...outcome, shown: shown.join(''), logged: debug.all()[0]! };
    };

    it('fails with the words of an error the endpoint sent in the middle, after what it had said', async () => {
      const { error, shown, logged } = await ask([dialect.text('Half an '), dialect.error('Provider overloaded'), dialect.text('answer')]);
      expect(error).toMatchObject({ name: 'LlmError', code: 'http', message: expect.stringContaining('Provider overloaded') as string });
      expect(shown).toBe('Half an ');
      expect(logged).toMatchObject({ status: 200, error: expect.stringContaining('Provider overloaded') as string, responseBody: expect.stringContaining('Half an ') as string });
    });

    it('fails when the stream ends before the answer does', async () => {
      const { error, shown } = await ask([dialect.text('Half an ')]);
      expect(error).toMatchObject({ name: 'LlmError', code: 'bad-reply', message: expect.stringMatching(/before .* complete/) as string });
      expect(shown).toBe('Half an ');
    });

    it('names the error of an endpoint that answers a streamed request with an error body', async () => {
      fake = installFakeFetch([jsonReply({ error: { message: 'No credits left' } })]);
      await expect(clientOf(dialect).client.chat(ASK, { ...options, onDelta: () => undefined })).rejects.toMatchObject({ code: 'http', message: expect.stringContaining('No credits left') as string });
    });

    it('says when the output limit cut it, and only then', async () => {
      expect((await ask([dialect.text('Half'), dialect.end('length')])).result).toMatchObject({ text: 'Half', truncated: true });
      expect((await ask([dialect.text('Whole'), dialect.end()])).result?.truncated).toBeUndefined();
    });

    it('is read to its end when nobody can show it any more', async () => {
      fake = installFakeFetch([streamReply([dialect.text('Hi'), dialect.end()])]);
      const answer = clientOf(dialect).client.chat(ASK, {
        ...options,
        onDelta: () => {
          throw new Error('the window is gone');
        },
      });
      await expect(answer).resolves.toMatchObject({ text: 'Hi' });
    });
  });
});
