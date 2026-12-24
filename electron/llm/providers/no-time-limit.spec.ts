import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { shortenFetchLimits, SilentServer } from '../../../test-support/short-fetch-limits';
import { clientOf, DIALECTS } from './dialects.testing';

vi.mock('electron', () => ({ app: { getPath: () => '' }, safeStorage: {} }));

/** ADR-0014: a model may be silent for longer than Node's own fetch waits, before its answer and in the middle of it. */
const ASK = [{ role: 'user' as const, content: 'a' }];

let restore: () => void;
let server: SilentServer | null = null;
beforeEach(async () => {
  restore = await shortenFetchLimits();
});
afterEach(async () => {
  restore();
  await server?.close();
  server = null;
});

describe.each(DIALECTS)('No time limit on $name', (dialect) => {
  it.each([
    ['headers', 'UND_ERR_HEADERS_TIMEOUT'],
    ['chunks', 'UND_ERR_BODY_TIMEOUT'],
  ] as const)('streamed, silent before or between the %s', async (silence, code) => {
    server = await SilentServer.start(silence, [dialect.text('Slow '), dialect.text('answer') + dialect.end()]);
    const shown: string[] = [];
    const reply = clientOf(dialect, server.url).client.chat(ASK, { onDelta: (delta) => shown.push(delta) });
    expect(await server.limitPasses()).toBe(code);
    server.answer();
    expect((await reply).text).toBe('Slow answer');
    expect(shown).toEqual(['Slow ', 'answer']);
  });

  it.each([
    ['headers', 'UND_ERR_HEADERS_TIMEOUT'],
    ['chunks', 'UND_ERR_BODY_TIMEOUT'],
  ] as const)('not streamed, silent before or between the %s', async (silence, code) => {
    const body = JSON.stringify(dialect.body('Slow answer'));
    server = await SilentServer.start(silence, [body.slice(0, 5), body.slice(5)], 'application/json');
    const reply = clientOf(dialect, server.url).client.chat(ASK);
    expect(await server.limitPasses()).toBe(code);
    server.answer();
    expect((await reply).text).toBe('Slow answer');
  });

  it('keeps the limit of a short check', async () => {
    server = await SilentServer.start('headers', ['{}', ''], 'application/json');
    const check = clientOf(dialect, server.url).client.testConnection();
    expect((await check).ok).toBe(false);
  });
});
