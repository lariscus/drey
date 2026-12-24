import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isAbortError } from '../../../shared/abort';
import { clientOf, DIALECTS } from './dialects.testing';

vi.mock('electron', () => ({ app: { getPath: () => '' }, safeStorage: {} }));

/** Stop while the body is still coming, against a real local server: it is a Stop, never a bad reply. */
const ASK = [{ role: 'user' as const, content: 'a' }];

let server: Server;
let respond: (res: ServerResponse) => void;
beforeEach(async () => {
  server = createServer((req, res) => {
    req.resume();
    respond(res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
});
afterEach(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

describe.each(DIALECTS)('Stop on $name', (dialect) => {
  const client = () => clientOf(dialect, `http://127.0.0.1:${(server.address() as AddressInfo).port}`).client;

  /** Sends the head and half a body, and stops once the client has the head. */
  const stopInBody = async (status: number, options: { readonly onDelta?: () => void } = {}): Promise<unknown> => {
    const stop = new AbortController();
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>) => {
      const answer = await real(...args);
      setImmediate(() => stop.abort());
      return answer;
    });
    respond = (res) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.write('{"half":');
    };
    try {
      return await client().chat(ASK, { ...options, signal: stop.signal }).catch((error: unknown) => error);
    } finally {
      vi.unstubAllGlobals();
    }
  };

  it('while an answer that is not streamed is read', async () => {
    expect(isAbortError(await stopInBody(200))).toBe(true);
  });

  it('while the words of a refusal are read, streamed or not', async () => {
    expect(isAbortError(await stopInBody(500))).toBe(true);
    expect(isAbortError(await stopInBody(500, { onDelta: () => undefined }))).toBe(true);
  });

  it('while a stream is read', async () => {
    expect(isAbortError(await stopInBody(200, { onDelta: () => undefined }))).toBe(true);
  });

  it('is told apart from a connection that broke in the body', async () => {
    respond = (res) => {
      res.writeHead(200, { 'content-type': 'application/json', 'content-length': '500' });
      res.write('{"half":', () => res.destroy());
    };
    const error = await client().chat(ASK).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect(isAbortError(error)).toBe(false);
    expect((error as Error).message).not.toContain('not JSON');
  });
});
