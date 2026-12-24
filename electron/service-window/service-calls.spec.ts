import { describe, expect, it, vi } from 'vitest';
import { JsonHttp } from './json-http';
import { ServiceCalls } from './service-calls';

/** Whom each call asks, and how long it waits. */
function rig(answers: Readonly<Record<string, unknown>> = {}) {
  const fetched = vi.fn(async (url: string, init?: { method?: string; body?: string; signal?: AbortSignal }) => {
    void init;
    return Response.json(answers[url] ?? { ok: true });
  });
  const set = { pid: 1, control: { port: 1, token: 'c' }, sessions: { sync: { port: 2, token: 's' }, mail: { port: 3, token: 'm' } } };
  return { fetched, calls: new ServiceCalls({ read: async () => set } as never, new JsonHttp(fetched)) };
}

describe('ServiceCalls', () => {
  it('asks each part for its sessions; an answer that is no list is none', async () => {
    const { calls } = rig({ 'http://127.0.0.1:2/status?view=window': { runs: [{ id: 'a' }] }, 'http://127.0.0.1:3/status?view=window': { runs: {} } });
    expect(await calls.runs()).toEqual([{ part: 'sync', info: { id: 'a' } }]);
  });

  it('an action on a session goes to its part, one of a part that is gone nowhere', async () => {
    const { calls, fetched } = rig();
    await calls.runAction({ part: 'mail', id: 'a' }, 'stop');
    expect(fetched.mock.calls.map(([url]) => url)).toEqual(['http://127.0.0.1:3/stop']);
    expect(await calls.runAction({ part: 'gone', id: 'a' }, 'stop')).toMatchObject({ ok: false });
  });

  it('waits for an action longer than the service does, and says that the owner was asked', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const { calls, fetched } = rig();
    await calls.component('sync', 'restart');
    await calls.choose('sync', 'end', true);
    expect(timeout.mock.calls.map(([ms]) => ms >= 125_000 || ms)).toEqual([true, expect.any(Number)]);
    expect(timeout.mock.calls[1]![0]).toBeGreaterThan(60_000);
    expect(JSON.parse(fetched.mock.calls[1]![1]!.body!)).toEqual({ entry: 'end', confirmed: true });
    timeout.mockRestore();
  });
});
