import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PluginServicePart } from '../../shared/plugin-api';
import { DreyService, type DreyServiceDeps } from './drey-service';
import { FakeService, fakeHome, fakePart } from './service.fake';
import { serviceQuitGuard } from './service-quit';
import type { DreyServicePart } from './service-types';

/** A part that hangs or leaves costs the other parts and Drey itself nothing but its limit. */
let place: ReturnType<typeof fakeHome>;
let running: FakeService[];
let own: DreyService;
let spawned: string[][];

const never = (): Promise<never> => new Promise(() => undefined);
const LIMITS = { found: 20, prepare: 20, answers: 20, connect: 20, follow: 20, work: 20, waiting: 20, endWork: 20 };

function drey(over: Partial<DreyServiceDeps> = {}): DreyService {
  const spawn = async (parts: readonly DreyServicePart[]): Promise<number> => {
    spawned.push(parts.map(({ id }) => id));
    running.push(await FakeService.start(place.home, { parts: parts.map(({ id }) => id) }));
    return process.pid;
  };
  const launch = { spawn, autostart: async () => undefined, autostartOwner: async () => 'none' as const };
  own = new DreyService({ entry: 'service-entry.js', plugins: 'P', partsReady: async () => undefined, foreign: () => 'f', newer: () => 'w', nothing: () => 'n', packaged: false, log: () => undefined, home: place.home, launch, env: {}, upWaitMs: 5_000, partLimits: LIMITS, ...over });
  return own;
}

beforeEach(() => {
  place = fakeHome();
  running = [];
  spawned = [];
});
afterEach(async () => {
  void own.close();
  await Promise.all(running.map((service) => service.end()));
  place.end();
});

describe('a part that hangs', () => {
  it.each(['prepare', 'answers', 'connect'] as const)('in %s fails for itself with the reason, and the other one is connected', async (call) => {
    const service = drey();
    const bad = service.register(fakePart('bad', { [call]: never } as Partial<PluginServicePart>)).link;
    const good = service.register(fakePart('good')).link;
    await expect(bad.start()).rejects.toThrow(`"bad" did not answer within 0.02 s (${call})`);
    expect(good.standing.state).toBe('ready');
    expect(spawned).toEqual([call === 'prepare' ? ['good'] : ['bad', 'good']]);
  });

  it('in connect counts as soon as it is through, but not in another service', async () => {
    const service = drey();
    let through = (): void => undefined;
    const { link } = service.register(fakePart('notes', { connect: () => new Promise<void>((resolve) => (through = resolve)) }));
    await expect(link.start()).rejects.toThrow('did not answer');
    expect((await service.control.status()).unconnected).toContain('did not answer');
    through();
    await vi.waitFor(() => expect(link.standing.state).toBe('ready'));
    expect((await service.control.status()).unconnected).toBeNull();
    await vi.waitFor(() => expect(running[0]?.dreys).toBe(1));
  });

  it('when a running service was found does not keep it from being used', async () => {
    running.push(await FakeService.start(place.home, { parts: ['notes'] }));
    expect(await drey().register(fakePart('notes', { found: never })).link.start()).toBe('ready');
  });

  it('in follow leaves the others to theirs', async () => {
    const service = drey();
    const follow = vi.fn(async () => 'foreign' as const);
    const bad = service.register(fakePart('bad', { follow: never })).link;
    const good = service.register(fakePart('good', { follow })).link;
    await good.start();
    good.lost();
    await vi.waitFor(() => expect(good.standing.state).toBe('failed'));
    expect(bad.standing.state).toBe('ready');
  });

  it('in work or endWork never keeps Drey open', async () => {
    const service = drey();
    service.register(fakePart('bad', { work: never, endWork: never }));
    service.register(fakePart('good', { work: async () => 1 }));
    const ask = vi.fn(async () => 1);
    const quit = serviceQuitGuard({ outlives: async () => false, keepOn: never, work: () => service.workAtQuit(1), endWork: () => service.endWork(), endIdle: () => service.endIdle(), leave: () => undefined, ask, t: (key) => key, log: () => undefined });
    expect(await quit()).toBe(true);
    expect(ask).toHaveBeenCalledOnce();
  });
});

describe('a part whose plugin ends during its start', () => {
  it('is not connected, and the service hears of no Drey', async () => {
    const service = drey({ partLimits: { ...LIMITS, answers: 10_000 } });
    const connect = vi.fn(async () => undefined);
    let answer = (_up: boolean): void => undefined;
    const answers = vi.fn(() => new Promise<boolean>((resolve) => (answer = resolve)));
    const { link, end } = service.register(fakePart('notes', { answers, connect }));
    const started = link.start();
    await vi.waitFor(() => expect(answers).toHaveBeenCalled());
    end();
    answer(true);
    expect(await started).toBe('nothing');
    expect(connect).not.toHaveBeenCalled();
    expect(running[0]?.dreys).toBe(0);
  });

  it('before the service was started starts none', async () => {
    const service = drey();
    const { link, end } = service.register(fakePart('notes', { prepare: async () => (end(), { vault: null }) }));
    expect(await link.start()).toBe('nothing');
    expect(spawned).toEqual([]);
  });
});

describe('plugins that do not become active', () => {
  it('fail the start, not every one after it', async () => {
    const partsReady = vi.fn(async () => undefined).mockRejectedValueOnce(new Error('the plugins did not start'));
    const { link } = drey({ partsReady }).register(fakePart('notes'));
    await expect(link.start()).rejects.toThrow('the plugins did not start');
    expect(await link.start()).toBe('ready');
  });
});
