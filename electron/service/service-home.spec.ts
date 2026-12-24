import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ServiceLock } from '../../packages/drey-service/src/service-lock';
import { FakeService, fakeHome, type FakeReply } from './service.fake';
import { ServiceHome } from './service-home';

let place: ReturnType<typeof fakeHome>;
let service: FakeService | null;

beforeEach(() => {
  place = fakeHome();
  service = null;
});
afterEach(async () => {
  await service?.end();
  place.end();
});

const home = (): ServiceHome => new ServiceHome(place.home, () => undefined, { leaveMs: 1 });

describe('a handover', () => {
  it.each([
    ['is refused', { status: 409, body: { error: 'a run is in its gate' } }, 'a run is in its gate'],
    ['is not understood', { status: 401 }, 'the service answered 401'],
  ])('that %s is none, and the page has the reason', async (_what, reply: FakeReply, reason) => {
    service = await FakeService.start(place.home, {}, () => reply);
    const own = home();
    expect(await own.handOver(service.lock, 'newer-build', 'predates')).toBe(false);
    expect(own.deferred).toBe(reason);
  });

  it('that nobody answered is none', async () => {
    const gone = await FakeService.start(place.home);
    await gone.end();
    expect(await home().handOver(gone.lock, 'newer-build', 'predates')).toBe(false);
  });

  it('the service does not answer is over after its time, and the page has the reason', async () => {
    const server = createServer(() => undefined);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const own = new ServiceHome(place.home, () => undefined, { callMs: 20 });
    expect(await own.handOver({ pid: 1, port: (server.address() as AddressInfo).port, token: 't' } as ServiceLock, 'newer-build', 'predates')).toBe(false);
    expect(own.deferred).toBe('Drey Service did not answer within 0.02 s');
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  });

  it('the service agreed to is one', async () => {
    service = await FakeService.start(place.home);
    expect(await home().handOver(service.lock, 'newer-build', 'predates')).toBe(true);
  });
});

describe('whether a service is needed', () => {
  const statusOf = (sleep: unknown) => (route: string) => (route === '/status' ? { status: 200, body: { sleep } } : undefined);

  it('it says itself; one that does not say, or has just started, is', async () => {
    service = await FakeService.start(place.home, {}, statusOf({ sleep: true }));
    const { lock } = service;
    expect(await home().needed(lock)).toBe(false);
    expect(await home().needed({ ...lock, startedAt: new Date().toISOString() })).toBe(true);
    await service.end();
    expect(await home().needed(lock)).toBe(true);
    service = await FakeService.start(place.home, {}, statusOf({ sleep: false, reason: 'drey' }));
    expect(await home().needed(service.lock)).toBe(true);
  });
});

describe('the settings file', () => {
  it('two that write at the same time lose nothing of each other; after its end one writes nothing', async () => {
    const own = home();
    const [first, second] = [own.settings([{ key: 'key', what: 'k' } as never]), own.settings()];
    await Promise.all([first.setMany([['a', 1], ['key', 's']]), second.set('b', 2), first.set('c', 3)]);
    const file = (): unknown => JSON.parse(readFileSync(path.join(place.home, 'config.json'), 'utf8'));
    expect(file()).toEqual({ a: 1, b: 2, c: 3 });
    expect([first.secretReceived('key'), second.secretsReceived()]).toEqual([true, false]);
    first.end();
    await expect(first.set('a', 9)).rejects.toThrow('starts already');
    expect(file()).toEqual({ a: 1, b: 2, c: 3 });
  });
});
