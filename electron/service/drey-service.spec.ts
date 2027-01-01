import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildStamp } from '../../packages/drey-service/src/build-stamp';
import type { ServiceLock } from '../../packages/drey-service/src/service-lock';
import { DreyService, type DreyServiceDeps } from './drey-service';
import { FakeService, fakeHome, fakePart, type FakeReply } from './service.fake';
import type { ServiceLaunch } from './service-launch';
import type { DreyServicePart } from './service-types';

/** Drey starts, uses, replaces and looks after the one service for its parts; the service is a server of this process. */
let place: ReturnType<typeof fakeHome>;
let running: FakeService[];
let dreys: DreyService[];

beforeEach(() => {
  place = fakeHome();
  running = [];
  dreys = [];
});
afterEach(async () => {
  dreys.forEach((drey) => void drey.close());
  await Promise.all(running.map((service) => service.end()));
  place.end();
});

async function runs(lock: Partial<ServiceLock> = {}, reply?: (route: string, body: unknown) => FakeReply | undefined): Promise<FakeService> {
  const service = await FakeService.start(place.home, lock, reply);
  running.push(service);
  return service;
}

type Spawn = { readonly parts: readonly string[]; readonly vault: string | null };

/** A Drey whose service comes up with the parts it was started with; `next` is the pid of a service started later. */
function drey(over: Partial<DreyServiceDeps> & { readonly up?: Partial<ServiceLock> } = {}) {
  const spawns: Spawn[] = [];
  const launch: ServiceLaunch = {
    spawn: vi.fn(async (parts: readonly DreyServicePart[], vault: string | null) => {
      spawns.push({ parts: parts.map(({ id }) => id), vault });
      await runs({ parts: parts.map(({ id }) => id), startedAt: `2026-12-22T1${spawns.length}:00:00.000Z`, ...over.up });
      return process.pid;
    }),
    autostart: vi.fn(async () => undefined),
    autostartOwner: vi.fn(async () => 'none' as const),
  };
  const log: string[] = [];
  const service = new DreyService({
    entry: path.join(place.home, 'service-entry.js'),
    plugins: 'C:/plugins',
    partsReady: async () => undefined,
    foreign: () => 'another Drey runs it',
    newer: () => 'a newer Drey runs it',
    nothing: () => 'nothing needs it',
    packaged: false,
    log: (message) => log.push(message),
    home: place.home,
    launch,
    env: {},
    upWaitMs: 1_000,
    ...over,
  });
  dreys.push(service);
  return { service, spawns, log };
}

describe('a start', () => {
  it('is left out once the installer is next', async () => {
    const { service, spawns } = drey({ installedIn: 'C:/Programs/drey' });
    const { link } = service.register(fakePart('notes'));
    expect(await service.update.makeReady({ ask: async () => 0, t: (key) => key })).toBe('gone');
    expect(await link.start()).toBe('nothing');
    expect(spawns).toEqual([]);
  });

  it('without a part starts no service, and the page is told that there is nothing to start it for', async () => {
    const { service, spawns } = drey();
    await service.startAll();
    expect(spawns).toEqual([]);
    expect(await service.control.status()).toMatchObject({ running: false, hasParts: false });
  });

  it('gives the part its settings, starts the service for its vault, connects it and says that a Drey is here', async () => {
    const { service, spawns } = drey();
    const connect = vi.fn(async () => undefined);
    const { link } = service.register(fakePart('notes', { prepare: async (settings) => (await settings.set('folder', 'x'), { vault: 'D:/notes' }), connect }));
    expect(await link.start()).toBe('ready');
    expect(spawns).toEqual([{ parts: ['notes'], vault: 'D:/notes' }]);
    expect(JSON.parse(readFileSync(path.join(place.home, 'config.json'), 'utf8'))).toEqual({ 'part.notes.folder': 'x' });
    expect(connect).toHaveBeenCalledOnce();
    expect(link.standing.state).toBe('ready');
    await vi.waitFor(() => expect(running[0]?.dreys).toBe(1));
  });

  it('waits until every plugin is active, so that one start takes in all parts', async () => {
    let ready = (): void => undefined;
    const active = new Promise<void>((resolve) => (ready = resolve));
    const { service, spawns } = drey({ partsReady: () => active });
    const first = service.register(fakePart('b')).link.start();
    const second = service.register(fakePart('a')).link.start();
    ready();
    expect(await Promise.all([first, second])).toEqual(['ready', 'ready']);
    expect(spawns).toEqual([{ parts: ['b', 'a'], vault: 'C:/work' }]);
  });

  it('a part with nothing to do yet goes along with the others; alone it starts nothing', async () => {
    const idle = fakePart('idle', { prepare: async () => null });
    const alone = drey();
    expect(await alone.service.register(idle).link.start()).toBe('nothing');
    expect(alone.spawns).toEqual([]);
    const both = drey();
    const { link } = both.service.register(idle);
    await both.service.register(fakePart('notes')).link.start();
    expect(both.spawns[0]?.parts).toEqual(['idle', 'notes']);
    expect(link.standing.state).toBe('unset');
  });

  it("a part whose settings cannot be handed over fails with its reason and does not stop the other's start", async () => {
    const { service, spawns } = drey();
    const bad = service.register(fakePart('bad', { prepare: () => Promise.reject(new Error('settings are unreadable')) })).link;
    const good = service.register(fakePart('good')).link;
    await expect(bad.start()).rejects.toThrow('settings are unreadable');
    expect(bad.standing).toMatchObject({ state: 'failed', reason: 'settings are unreadable' });
    expect(good.standing.state).toBe('ready');
    expect(spawns[0]?.parts).toEqual(['good']);
  });

  it('a part that did not start in the service fails with the reason of its row; the others are connected', async () => {
    const { service } = drey({ up: { components: { bad: { state: 'failed', detail: 'its file is damaged' } } } });
    const bad = service.register(fakePart('bad')).link;
    const good = service.register(fakePart('good')).link;
    await expect(bad.start()).rejects.toThrow('its file is damaged');
    expect(good.standing.state).toBe('ready');
  });

  it('takes a part that Drey itself brings: it has no file to name', async () => {
    const { service, spawns } = drey();
    service.register({ ...fakePart('mcp'), entry: null });
    await service.startAll();
    expect(spawns[0]?.parts).toEqual(['mcp']);
  });

  it('refuses a second part under one id', () => {
    const { service } = drey();
    service.register(fakePart('notes'));
    expect(() => service.register(fakePart('notes'))).toThrow('has a part "notes" already');
  });

  it('the part that says it owns the home writes there without a prefix; a second one that says so has no start', async () => {
    const { service } = drey();
    const old = service.register(fakePart('old', { ownsHome: true, prepare: async (settings) => (await settings.set('folder', 'x'), { vault: null }) }));
    const { link } = service.register(fakePart('new', { ownsHome: true }));
    await old.link.start();
    await expect(link.start()).rejects.toThrow('cannot have the home of Drey Service: it belongs to the part "old"');
    expect(JSON.parse(readFileSync(path.join(place.home, 'config.json'), 'utf8'))).toEqual({ 'service.homeOwner': 'old', folder: 'x' });
  });

  it("a part's settings are written under the boot claim: not beside a service that came up meanwhile, which is used then", async () => {
    const { service, spawns } = drey();
    const refused = vi.fn();
    const part = service.register(
      fakePart('notes', {
        prepare: async (settings) => {
          await settings.set('first', 1);
          await runs({ parts: ['notes'] });
          await settings.set('second', 2).catch((error: Error) => {
            refused(error.message);
            throw error;
          });
          return { vault: null };
        },
      }),
    ).link;
    expect(await part.start()).toBe('ready');
    expect([refused.mock.calls.length, refused.mock.calls[0]?.[0], spawns]).toEqual([1, expect.stringContaining('runs already'), []]);
    expect(JSON.parse(readFileSync(path.join(place.home, 'config.json'), 'utf8'))).toEqual({ 'part.notes.first': 1 });
    expect(existsSync(path.join(place.home, 'service.starting'))).toBe(false);
  });

  it.each(['my_part', 'Notes', 'service', ''])('refuses the id "%s", which the service would not take either', (id) => {
    expect(() => drey().service.register(fakePart(id))).toThrow('cannot name a part');
  });

  it('is off where DREY_SERVICE says so', async () => {
    const { service, spawns } = drey({ env: { DREY_SERVICE: 'off' } });
    expect(await service.register(fakePart('notes')).link.start()).toBe('nothing');
    expect(spawns).toEqual([]);
  });
});

describe('a running service', () => {
  const builtHere = async (): Promise<{ part: DreyServicePart; stamp: string }> => {
    const [entry, own] = [path.join(place.home, 'service-entry.js'), path.join(place.home, 'plugin', 'part.js')];
    mkdirSync(path.dirname(own));
    [entry, own].forEach((file) => writeFileSync(file, `// ${file}`));
    return { part: fakePart('notes', { entry: own }), stamp: (await buildStamp([{ entry }, { entry: own, ofPlugin: true }]))! };
  };

  it('of this build is used as it is; what it was found with is told first', async () => {
    const { part, stamp } = await builtHere();
    const service = await runs({ build: stamp, parts: ['notes'] });
    const calls: string[] = [];
    const { service: own, spawns } = drey();
    await own.register({ ...part, found: async ({ vaultPath }) => void calls.push(`found ${vaultPath}`), connect: async () => void calls.push('connect') }).link.start();
    expect(calls).toEqual(['found C:/work', 'connect']);
    expect(spawns).toEqual([]);
    expect(service.routes()).toEqual([]);
  });

  it('from before this build hands over, a new part alone being a new build', async () => {
    const { part, stamp } = await builtHere();
    writeFileSync(part.entry!, '// a newer part');
    const old = await runs({ build: stamp.replace(/^[^#]+/, '2026-01-01T00:00:00.000Z'), parts: ['notes'] });
    const { service: own, spawns } = drey();
    await own.register(part).link.start();
    expect(old.calls.map(({ route, body }) => [route, body])).toEqual([['/shutdown', { handover: true, reason: 'newer-build' }]]);
    expect(spawns).toHaveLength(1);
  });

  it('that runs without a part of this Drey hands over to one with it', async () => {
    const old = await runs({ parts: ['notes'] });
    const { service: own, spawns } = drey();
    own.register(fakePart('notes'));
    await own.register(fakePart('mail')).link.start();
    expect(old.calls[0]?.body).toEqual({ handover: true, reason: 'restart' });
    expect(spawns[0]?.parts).toEqual(['notes', 'mail']);
  });

  it('that cannot hand over now is used, its reason is on the page, and the missing part says that it is missing', async () => {
    await runs({ parts: ['notes'] }, (route) => (route === '/shutdown' ? { status: 409, body: { error: 'a run is in its gate' } } : undefined));
    const { service: own, spawns } = drey();
    const notes = own.register(fakePart('notes')).link;
    const mail = own.register(fakePart('mail')).link;
    await expect(mail.start()).rejects.toThrow('runs without its part "mail"');
    expect(notes.standing.state).toBe('ready');
    expect((await own.control.status()).deferred).toBe('a run is in its gate');
    expect(spawns).toEqual([]);
  });

  it('of a newer build that is needed stays also without a part of this Drey, which says so; unneeded it hands over', async () => {
    let sleep = false;
    const newer = await runs({ build: '2099-01-01T00:00:00.000Z#0000000000000000', parts: ['notes'] }, (route) => (route === '/status' ? { status: 200, body: { sleep: { sleep } } } : undefined));
    const { service: own, spawns } = drey();
    const notes = own.register(fakePart('notes')).link;
    const mail = own.register(fakePart('mail')).link;
    await expect(mail.start()).rejects.toThrow('a newer Drey runs it');
    expect(notes.standing.state).toBe('ready');
    expect((await own.control.status()).unconnected).toBe('a newer Drey runs it');
    expect(newer.routes()).toEqual([]);
    expect(await mail.adoptable(newer.lock)).toBe(false);
    sleep = true;
    expect(await mail.start()).toBe('ready');
    expect(newer.routes()).toEqual(['/shutdown']);
    expect(spawns).toHaveLength(1);
  });

  it('with a part this Drey does not know belongs to another one too and is never replaced', async () => {
    const other = await runs({ build: '2026-01-01T00:00:00.000Z#0000000000000000', parts: ['notes', 'mail'] });
    const { service: own } = drey();
    expect(await own.register(fakePart('notes')).link.start()).toBe('ready');
    expect(other.routes()).toEqual([]);
  });

  it('with a part no plugin here has makes way when nobody needs it: the owner took that plugin away', async () => {
    const left = await runs({ parts: ['notes', 'mail'] }, (route) => (route === '/status' ? { status: 200, body: { sleep: { sleep: true } } } : undefined));
    const { service: own, spawns } = drey();
    await own.register(fakePart('notes')).link.start();
    expect(left.calls[0]?.body).toEqual({ handover: true, reason: 'restart' });
    expect(spawns[0]?.parts).toEqual(['notes']);
  });

  it('with such a part that did not start is judged by its build, needed or not', async () => {
    const { part, stamp } = await builtHere();
    const old = await runs({ build: stamp.replace(/^[^#]+#.*/, '2026-01-01T00:00:00.000Z#0000000000000000'), parts: ['notes', 'mail'], components: { mail: { state: 'failed', detail: 'no file' } } });
    const { service: own } = drey();
    await own.register(part).link.start();
    expect(old.calls[0]?.body).toEqual({ handover: true, reason: 'newer-build' });
  });

  it('from before the parts is used by its answer alone', async () => {
    await runs();
    const { service: own, spawns } = drey();
    expect(await own.register(fakePart('crew', { answers: async () => true })).link.start()).toBe('ready');
    expect(spawns).toEqual([]);
  });

  it('that answers for none of its parts is no reason to start a second one', async () => {
    await runs();
    const { service: own, spawns } = drey({ upWaitMs: 1 });
    await expect(own.register(fakePart('crew', { answers: async () => false })).link.start()).rejects.toThrow('does not answer');
    expect(spawns).toEqual([]);
  });
});

describe('while Drey is open', () => {
  it('a crashed service comes back and its parts are connected again', async () => {
    const connect = vi.fn(async () => undefined);
    const { service, spawns } = drey();
    // The number of a process that is not there: the lock of a crashed one names it.
    const crashed = await runs({ pid: 2 ** 30, parts: ['notes'] });
    await service.register(fakePart('notes', { connect })).link.start();
    await vi.waitFor(() => expect(crashed.dreys).toBe(1));
    await crashed.end('crash');
    await vi.waitFor(() => expect(connect).toHaveBeenCalledTimes(2), { timeout: 10_000 });
    expect(spawns).toHaveLength(1);
  });

  it('a part that does not look itself is connected to the successor of its service', async () => {
    const connect = vi.fn(async () => undefined);
    const { service } = drey();
    const first = await runs({ parts: ['notes'] });
    const { link } = service.register(fakePart('notes', { connect }));
    await link.start();
    await vi.waitFor(() => expect(first.dreys).toBe(1));
    await runs({ parts: ['notes'], startedAt: '2026-12-22T11:00:00.000Z' });
    link.lost();
    await vi.waitFor(() => expect(connect).toHaveBeenCalledTimes(2));
    expect(connect).toHaveBeenLastCalledWith(expect.objectContaining({ startedAt: '2026-12-22T11:00:00.000Z' }));
  });

  it("what a part finds to be another Drey's is said in the owner's words", async () => {
    await runs({ parts: ['notes'] });
    const { service } = drey();
    const { link } = service.register(fakePart('notes', { follow: async () => 'foreign' }));
    await link.start();
    link.lost();
    await vi.waitFor(() => expect(link.standing).toMatchObject({ state: 'failed', reason: 'another Drey runs it' }));
  });

  it('ends the service with Drey when that was decided, unless another Drey uses it or has work there', async () => {
    for (const [dreyClients, waitsForDrey, ends] of [[1, false, true], [2, false, false], [1, true, false]] as const) {
      const asked: string[] = [];
      const fake = await runs({ parts: ['notes'] }, (route) => (asked.push(route), route === '/status' ? { status: 200, body: { dreyClients, waitsForDrey } } : undefined));
      const { service } = drey();
      service.register(fakePart('notes', {}));
      service.leaveWithDrey();
      await service.close();
      expect(asked.includes('/shutdown')).toBe(ends);
      await fake.end();
    }
  });

  it('the work of all parts counts for the question at quit', async () => {
    const { service } = drey();
    const endWork = vi.fn(async () => undefined);
    service.register(fakePart('a', { work: async () => 2, endWork, words: { work: (count) => `${count} syncs run.` } }));
    service.register(fakePart('b', { work: () => Promise.reject(new Error('gone')) }));
    expect(await service.workAtQuit(1)).toEqual({ count: 2, words: ['2 syncs run.'], other: 0, waiting: { count: 0, words: [], other: 0 }, sure: false });
    await service.endWork();
    expect(endWork).toHaveBeenCalledOnce();
  });

  it('a plugin that ends takes its part along: the service no longer sees this Drey, and nothing starts it', async () => {
    const service = await runs({ parts: ['notes'] });
    const { service: own } = drey();
    const { link, end } = own.register(fakePart('notes'));
    await link.start();
    await vi.waitFor(() => expect(service.dreys).toBe(1));
    end();
    await vi.waitFor(() => expect(service.dreys).toBe(0));
    await expect(link.start()).rejects.toThrow('ended');
    own.register(fakePart('notes'));
  });
});

describe('a stand-in', () => {
  const view = { pid: 0, startedAt: 's', build: 's', vaultPath: '', port: 1, token: 't', components: {} };

  it('is connected in place of the service; an installed Drey refuses it', async () => {
    const connect = vi.fn(async () => undefined);
    const { service, spawns } = drey();
    expect(await service.register(fakePart('crew', { standIn: view, connect })).link.start()).toBe('ready');
    expect(connect).toHaveBeenCalledWith(view);
    expect(spawns).toEqual([]);
    expect(existsSync(path.join(place.home, 'config.json'))).toBe(false);
    const packaged = drey({ packaged: true });
    await packaged.service.register(fakePart('crew', { standIn: view })).link.start();
    expect(packaged.spawns).toHaveLength(1);
  });
});
