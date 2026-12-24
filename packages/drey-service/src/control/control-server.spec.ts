import { afterEach, describe, expect, it, vi } from 'vitest';
import { ControlServer } from './control-server';
import type { RouteContext } from './route-context';

/** What a route does wrong must never end the service: every request gets an answer. */
describe('ControlServer', () => {
  let server: ControlServer | null = null;
  const errors = vi.fn();
  const unhandled = vi.fn();

  const ask = async (handle: (ctx: RouteContext) => void, path = '/x'): Promise<Response> => {
    process.on('unhandledRejection', unhandled);
    server = new ControlServer(() => 't', [{ handle: async (ctx) => (handle(ctx), true) }], errors);
    const port = await server.listen();
    return fetch(`http://127.0.0.1:${port}${path}`, { headers: { authorization: 'Bearer t' } });
  };

  afterEach(() => {
    server?.close();
    process.off('unhandledRejection', unhandled);
    expect(unhandled).not.toHaveBeenCalled();
    vi.clearAllMocks();
  });

  it('an answer JSON cannot write is a 500, and the server serves on', async () => {
    const circle: { self?: unknown } = {};
    circle.self = circle;
    for (const body of [{ n: 1n }, circle]) {
      const reply = await ask((ctx) => ctx.respond(200, body));
      expect([reply.status, await reply.json()]).toEqual([500, { ok: false, error: 'internal error' }]);
      server!.close();
    }
    expect(errors).toHaveBeenCalledTimes(2);
  });

  it('a route that fails after it began to answer ends that answer only', async () => {
    const reply = await ask((ctx) => {
      ctx.stream().write('data: 1\n\n');
      throw new Error('late');
    });
    expect(await reply.text()).toBe('data: 1\n\n');
    expect(errors).toHaveBeenCalledWith('control: late');
  });

  it('an address that cannot be read is answered', async () => {
    expect((await ask(() => undefined, '//')).status).toBe(500);
  });
});
