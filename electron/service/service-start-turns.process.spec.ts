import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HOME_OWNER_KEY } from '../../packages/drey-service/src/home-owner';
import { PLUGIN_PART_LIMITS_MS } from '../../shared/plugin-api';
import { DreyService } from './drey-service';
import { FakeService, fakeHome, fakePart } from './service.fake';

/** A start beside another Drey's, and beside a home that is somebody's already. */
let place: ReturnType<typeof fakeHome>;
let running: FakeService[];
let spawned: string[][];
const drey = new Set<DreyService>();

beforeEach(() => {
  place = fakeHome();
  running = [];
  spawned = [];
});
afterEach(async () => {
  drey.forEach((one) => void one.close());
  drey.clear();
  await Promise.all(running.map((service) => service.end()));
  place.end();
});

const config = (): string => path.join(place.home, 'config.json');
const stored = (): unknown => JSON.parse(readFileSync(config(), 'utf8'));
const runs = async (parts: readonly string[]): Promise<void> => void running.push(await FakeService.start(place.home, { parts }));

function service(prepareMs: number = PLUGIN_PART_LIMITS_MS.prepare): DreyService {
  const one = new DreyService({
    entry: path.join(place.home, 'service-entry.js'),
    plugins: 'C:/plugins',
    partsReady: async () => undefined,
    foreign: () => 'foreign',
    newer: () => 'newer',
    nothing: () => 'nothing',
    packaged: false,
    log: () => undefined,
    home: place.home,
    launch: {
      spawn: async (parts) => {
        spawned.push(parts.map(({ id }) => id));
        await runs(parts.map(({ id }) => id));
        return process.pid;
      },
      autostart: async () => undefined, autostartOwner: async () => 'none',
    },
    env: {},
    // The birth of the process that boots is asked of Windows in a process of its own: seconds on a busy machine.
    upWaitMs: 40_000,
    partLimits: { ...PLUGIN_PART_LIMITS_MS, prepare: prepareMs },
  });
  drey.add(one);
  return one;
}

describe('a start while the service of another Drey boots', () => {
  const marker = (): string => path.join(place.home, 'service.starting');
  /** The other one is up. */
  const up = async (): Promise<void> => {
    await runs(['notes']);
    rmSync(marker());
  };

  it('waits for it outside the time a part has, and uses it', async () => {
    writeFileSync(marker(), String(process.ppid));
    const prepare = vi.fn(async () => ({ vault: null }));
    const { link } = service(50).register(fakePart('notes', { prepare }));
    const start = link.start();
    await new Promise((resolve) => setTimeout(resolve, 200));
    await up();
    expect(await start).toBe('ready');
    expect([prepare.mock.calls.length, spawned]).toEqual([0, []]);
  });

  it('that began while a part prepares: the part takes the service that came', async () => {
    const { link } = service(50).register(
      fakePart('notes', {
        prepare: async (settings) => {
          writeFileSync(marker(), String(process.ppid));
          setTimeout(() => void up(), 200);
          await settings.set('folder', 'x');
          return { vault: null };
        },
      }),
    );
    expect(await link.start()).toBe('ready');
    expect([spawned, existsSync(config())]).toEqual([[], false]);
  });
});

describe('a home that is somebody\'s', () => {
  const writes = async (settings: Parameters<ReturnType<typeof fakePart>['prepare']>[0]) => (await settings.set('folder', 'x'), { vault: null });

  it('goes to the part it remembers, though another registered first; that one starts without the service and says why', async () => {
    writeFileSync(config(), JSON.stringify({ [HOME_OWNER_KEY]: 'old' }));
    const one = service();
    const eager = one.register(fakePart('eager', { ownsHome: true, prepare: writes })).link;
    const old = one.register(fakePart('old', { ownsHome: true, prepare: writes })).link;
    expect(await old.start()).toBe('ready');
    await expect(eager.start()).rejects.toThrow('"eager" cannot have the home of Drey Service: it belongs to the part "old"');
    expect(eager.standing.state).toBe('failed');
    expect(spawned).toEqual([['old']]);
    expect(stored()).toEqual({ [HOME_OWNER_KEY]: 'old', folder: 'x' });
  });

  it('is closed to another while that part is away', async () => {
    writeFileSync(config(), JSON.stringify({ 'remote.port': 7 }));
    const { link } = service().register(fakePart('eager', { ownsHome: true, prepare: writes }));
    await expect(link.start()).rejects.toThrow(`add "service.homeOwner": "eager" to ${config()}`);
    expect([spawned, stored()]).toEqual([[], { 'remote.port': 7 }]);
  });

  it('stays with the part whose start failed after it had written there', async () => {
    const one = service();
    const prepare = vi.fn(writes).mockImplementationOnce(async (settings) => {
      await settings.set('folder', 'x');
      throw new Error('no folder');
    });
    const { link } = one.register(fakePart('new', { ownsHome: true, prepare }));
    await expect(link.start()).rejects.toThrow('no folder');
    expect(await link.start()).toBe('ready');
  });

  it('that cannot be read refuses nobody while its service runs; a cold start stops where the part prepares', async () => {
    writeFileSync(config(), '{"service.tok');
    const cold = service().register(fakePart('old', { ownsHome: true, prepare: writes })).link;
    await expect(cold.start()).rejects.toThrow('cannot be read');
    await runs(['old']);
    const one = service();
    const eager = one.register(fakePart('eager', { ownsHome: true })).link;
    expect(await one.register(fakePart('old', { ownsHome: true })).link.start()).toBe('ready');
    await expect(eager.start()).rejects.toThrow('belongs to the part "old"');
    expect([spawned, running[0]!.routes()]).toEqual([[], []]);
  });

  it('refused to a second part does not fail the start of the service, and the reason goes with its plugin', async () => {
    writeFileSync(config(), JSON.stringify({ [HOME_OWNER_KEY]: 'old' }));
    const one = service();
    const eager = one.register(fakePart('eager', { ownsHome: true }));
    const old = one.register(fakePart('old', { ownsHome: true }));
    expect(await one.startAll()).toBe('ready');
    await expect(eager.link.start()).rejects.toThrow('belongs to the part "old"');
    expect((await one.control.status()).unconnected).toContain('belongs to the part "old"');
    eager.end();
    expect((await one.control.status()).unconnected).toBeNull();
    old.end();
    one.register(fakePart('late', { ownsHome: true }));
    await expect(one.startAll()).rejects.toThrow('belongs to the part "old"');
  });

  it('without a note goes to the part that knows what lies there', async () => {
    writeFileSync(config(), JSON.stringify({ 'remote.port': 7 }));
    const one = service();
    one.register(fakePart('eager', { ownsHome: true }));
    expect(await one.register(fakePart('old', { ownsHome: true, homeKeys: ['remote.port'], prepare: writes })).link.start()).toBe('ready');
    expect(stored()).toEqual({ [HOME_OWNER_KEY]: 'old', 'remote.port': 7, folder: 'x' });
  });
});
