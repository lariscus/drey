import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RedirectServers } from '../../../test-support/redirect-servers';
import { clientOf, DIALECTS } from './dialects.testing';

vi.mock('electron', () => ({ app: { getPath: () => '' }, safeStorage: {} }));

/** A server cannot send a request on to another address: the prompt and the key were meant for this one. */
const ASK = [{ role: 'user' as const, content: 'a private word' }];

let servers: RedirectServers;
beforeEach(async () => {
  servers = await RedirectServers.start();
  servers.redirect = ({ path }) => ({ status: 307, to: `${servers.back}${path}` });
});
afterEach(() => servers.close());

describe.each(DIALECTS)('A redirect to another address on $name', (dialect) => {
  const told = (): string => `The server at ${servers.front} redirects to ${servers.back}. Enter ${servers.back} as the address if you trust it.`;

  it('is not followed by a chat, streamed or not', async () => {
    const { client } = clientOf(dialect, servers.front);
    await expect(client.chat(ASK)).rejects.toThrow(told());
    await expect(client.chat(ASK, { onDelta: () => undefined })).rejects.toThrow(told());
    expect(servers.asked).toHaveLength(2);
    expect(servers.arrived).toEqual([]);
  });

  it('is not followed by the model list and the test, which names the target', async () => {
    const { client } = clientOf(dialect, servers.front);
    await expect(client.listModels()).rejects.toThrow(told());
    expect(await client.testConnection()).toEqual({ ok: false, message: told(), models: [] });
    expect(servers.arrived).toEqual([]);
  });
});
