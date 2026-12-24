import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { shortenFetchLimits, SilentServer, type Silence } from '../../test-support/short-fetch-limits';
import { untimedFetch } from './untimed-fetch';

const CODE: Record<Silence, string> = { headers: 'UND_ERR_HEADERS_TIMEOUT', chunks: 'UND_ERR_BODY_TIMEOUT' };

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

describe('untimedFetch', () => {
  it.each(['headers', 'chunks'] as const)('waits past the limit that ends a plain fetch (%s)', async (silence) => {
    server = await SilentServer.start(silence, ['one ', 'two']);
    const answer = untimedFetch(`${server.url}/ask`, { method: 'POST', body: 'q' }).then((res) => res.text());
    expect(await server.limitPasses()).toBe(CODE[silence]);
    server.answer();
    expect(await answer).toBe('one two');
    expect(server.seen).toEqual([{ path: '/ask', body: 'q' }]);
  });

  it('hands on a piece as soon as it is there', async () => {
    server = await SilentServer.start('chunks', ['one ', 'two']);
    const reader = (await untimedFetch(server.url)).body!.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('one ');
    server.answer();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('two');
  });

  it.each(['headers', 'chunks'] as const)('ends at once when it is stopped (%s)', async (silence) => {
    server = await SilentServer.start(silence, ['one ', 'two']);
    const stop = new AbortController();
    const answer = untimedFetch(server.url, { signal: stop.signal }).then((res) => res.text());
    await server.waiting();
    stop.abort();
    await expect(answer).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('sends nothing when it was stopped before', async () => {
    server = await SilentServer.start('headers', ['one ', 'two']);
    await expect(untimedFetch(server.url, { signal: AbortSignal.abort() })).rejects.toMatchObject({ name: 'AbortError' });
    expect(server.seen).toEqual([]);
  });

  it('follows a redirect, with the limit off behind it too', async () => {
    server = await SilentServer.start('headers', ['one ', 'two']);
    const target = `${server.url}/moved`;
    const front = createServer((req, res) => {
      req.resume();
      res.writeHead(307, { location: target }).end();
    });
    await new Promise<void>((resolve) => front.listen(0, '127.0.0.1', resolve));
    try {
      const answer = untimedFetch(`http://127.0.0.1:${(front.address() as AddressInfo).port}`, { method: 'POST', body: 'q' }).then((res) => res.text());
      expect(await server.limitPasses()).toBe(CODE.headers);
      server.answer();
      expect(await answer).toBe('one two');
      expect(server.seen).toEqual([{ path: '/moved', body: 'q' }]);
    } finally {
      front.closeAllConnections();
      await new Promise((resolve) => front.close(resolve));
    }
  });
});
