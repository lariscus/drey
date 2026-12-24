import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RedirectServers } from '../../test-support/redirect-servers';
import { modelFetch, ModelRedirectError } from './model-fetch';

/** A model request carries the prompt and the key; both are meant for one address. The keys here are invented. */
let servers: RedirectServers;
beforeEach(async () => {
  servers = await RedirectServers.start();
});
afterEach(() => servers.close());

const post = (headers: Record<string, string> = {}): Promise<Response> => modelFetch(servers.front, `${servers.front}/chat/completions`, { method: 'POST', body: '{"q":1}', headers });

describe('modelFetch', () => {
  it.each([301, 302, 303, 307, 308])('sends nothing on to another address (%s), whatever header the key is in', async (status) => {
    servers.redirect = () => ({ status, to: `${servers.back}/v1/chat/completions?token=secret` });
    for (const headers of [{}, { authorization: 'Bearer invented' }, { 'x-api-key': 'invented' }, { 'x-own': 'invented' }] as Record<string, string>[]) {
      const failure = await post(headers).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(ModelRedirectError);
      expect((failure as Error).message).toBe(`The server at ${servers.front} redirects to ${servers.back}/v1. Enter ${servers.back}/v1 as the address if you trust it.`);
    }
    expect(servers.arrived).toEqual([]);
  });

  it('takes another port, path or scheme of the same host as another address', async () => {
    for (const to of ['/v2/chat/completions', servers.front.replace('http:', 'https:') + '/chat/completions', '/chat/completions?to=other']) {
      servers.redirect = () => ({ status: 307, to });
      await expect(post()).rejects.toBeInstanceOf(ModelRedirectError);
    }
    expect(servers.asked).toHaveLength(3);
  });

  it.each([307, 308])('goes on at the same address in another spelling (%s), with method, body and headers', async (status) => {
    servers.redirect = ({ path }) => (path.endsWith('/') ? null : { status, to: `${path}/` });
    const answer = await post({ 'x-api-key': 'invented' });
    expect(await answer.text()).toBe(servers.reply);
    expect(servers.asked.at(-1)).toMatchObject({ method: 'POST', path: '/chat/completions/', body: '{"q":1}', headers: { 'x-api-key': 'invented' } });
  });

  it('ends a circle, and a redirect without a usable target, with a plain error', async () => {
    servers.redirect = ({ path }) => ({ status: 307, to: path });
    await expect(post()).rejects.toThrow(`The server at ${servers.front} redirects without a usable address.`);
    expect(servers.asked.length).toBeLessThan(10);
    servers.redirect = () => ({ status: 307, to: 'file:///c:/secret' });
    await expect(post()).rejects.toThrow('without a usable address');
  });

  it('hands on every other answer as it is', async () => {
    servers.redirect = () => null;
    expect((await post()).status).toBe(200);
  });
});
