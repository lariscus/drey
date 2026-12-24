import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { serviceControlRequestOf } from '../../shared/service-settings';
import { FakeService, fakeHome, type FakeReply } from './service.fake';
import { NO_WORK } from './part-words';
import { ServiceControl } from './service-control';
import { ServiceHome } from './service-home';

/** What Settings, Background service draws and asks for, over the lock file and the control port (req-165). */
let place: ReturnType<typeof fakeHome>;
let service: FakeService | null;

beforeEach(() => {
  place = fakeHome();
  service = null;
});
afterEach(async () => {
  await service?.end().catch(() => undefined);
  place.end();
});

const row = (state: 'running' | 'sleeping' | 'stopped', more: object = {}): { state: typeof state; detail: null } => ({ state, detail: null, ...more });

async function run(reply: (route: string) => FakeReply | undefined = () => undefined): Promise<FakeService> {
  service = await FakeService.start(place.home, { components: { index: row('running'), sync: row('sleeping'), clock: row('running') } }, reply);
  return service;
}

function control(over: { work?: () => Promise<number>; hasParts?: boolean; came?: 'nothing' } = {}) {
  const start = vi.fn(async (): Promise<'ready' | 'nothing'> => over.came ?? 'ready');
  const stopping = vi.fn();
  return { start, stopping, control: new ServiceControl({ home: new ServiceHome(place.home, () => undefined), work: async () => ({ ...NO_WORK, count: await (over.work?.() ?? 2) }), stays: () => 'It stays while it syncs.', hasParts: () => over.hasParts ?? true, unconnected: () => null, start, nothing: () => 'nothing needs it', stopping }) };
}

describe('ServiceControl.status', () => {
  it('is stopped, with the home and whether there is something to start it for, when there is no lock', async () => {
    expect(await control({ hasParts: false }).control.status()).toMatchObject({ running: false, home: place.home, logFolder: path.join(place.home, 'logs'), hasParts: false, components: [] });
  });

  it('is stopped when nothing answers on the port of the lock', async () => {
    await (await run()).end('crash');
    expect((await control().control.status()).running).toBe(false);
  });

  it('reads a live service: start time, live runs and every component, those with a view first and in its order', async () => {
    const settings = { about: 'Two folders.', state: 'asleep until eight', actions: ['start'] };
    const rows = { sync: { label: 'Folder sync', detail: '', actions: [], settings }, index: { label: 'Index', detail: '', actions: [], settings: null }, other: { label: 'Gone', detail: '', actions: [], settings } };
    await run((route) => (route === '/view' ? { status: 200, body: { ok: true, parts: { notes: { rows } } } } : undefined));
    expect(await control().control.status()).toEqual({
      running: true,
      hasParts: true,
      home: place.home,
      logFolder: path.join(place.home, 'logs'),
      startedAt: '2026-12-22T10:00:00.000Z',
      liveRuns: 2,
      deferred: null,
      unconnected: null,
      stays: 'It stays while it syncs.',
      components: [
        { name: 'sync', state: 'sleeping', detail: null, row: { ...settings, label: 'Folder sync' } },
        { name: 'index', state: 'running', detail: null, row: null },
        { name: 'clock', state: 'running', detail: null },
      ],
    });
  });

  it('a service that does not say what its parts show has its components by name', async () => {
    await run((route) => (route === '/view' ? { status: 404 } : undefined));
    expect((await control().control.status()).components).toEqual(['index', 'sync', 'clock'].map((name) => ({ name, state: name === 'sync' ? 'sleeping' : 'running', detail: null })));
  });

  it('survives a part that cannot say how much it works on', async () => {
    await run();
    expect((await control({ work: () => Promise.reject(new Error('no answer')) }).control.status()).liveRuns).toBe(0);
  });
});

describe('ServiceControl.control', () => {
  it("a component's action goes to the service with its token, and its refusal comes back", async () => {
    const { calls } = await run((route) => (route.endsWith('/stop') ? { status: 409, body: { ok: false, error: 'busy' } } : undefined));
    const asked = control().control;
    expect(await asked.control({ target: 'component', name: 'sync', action: 'start' })).toEqual({ ok: true });
    expect(await asked.control({ target: 'component', name: 'sync', action: 'stop' })).toEqual({ ok: false, error: 'busy' });
    expect(calls.map(({ route, token }) => [route, token])).toEqual([
      ['/components/sync/start', 'Bearer secret'],
      ['/components/sync/stop', 'Bearer secret'],
    ]);
  });

  it('without a service there is no component to act on', async () => {
    expect((await control().control.control({ target: 'component', name: 'sync', action: 'start' })).ok).toBe(false);
  });

  it('Open Drey Service asks the service for its window', async () => {
    const running = await run();
    expect(await control().control.control({ target: 'window', action: 'open' })).toEqual({ ok: true });
    expect(running.routes()).toEqual(['/window/open']);
  });

  it('Stop asks the service to leave, is told first so nothing brings it back, and starts nothing', async () => {
    const running = await run();
    const asked = control();
    expect(await asked.control.control({ target: 'service', action: 'stop' })).toEqual({ ok: true });
    expect(running.calls).toEqual([{ route: '/shutdown', body: {}, token: 'Bearer secret' }]);
    expect(asked.stopping).toHaveBeenCalledOnce();
    expect(asked.start).not.toHaveBeenCalled();
  });

  it('Start stops nothing', async () => {
    const running = await run();
    const asked = control();
    await asked.control.control({ target: 'service', action: 'start' });
    expect(running.calls).toEqual([]);
    expect(asked.start).toHaveBeenCalledOnce();
  });

  it("Restart is the service's own, then Drey connects to the successor", async () => {
    const successors: Promise<FakeService>[] = [];
    await run((route) => {
      if (route === '/restart') {
        successors.push(FakeService.start(place.home, { pid: process.ppid }));
      }
      return undefined;
    });
    const asked = control();
    expect(await asked.control.control({ target: 'service', action: 'restart' })).toEqual({ ok: true });
    expect(asked.start).toHaveBeenCalledOnce();
    await Promise.all(successors.map(async (one) => (await one).end()));
  });

  it('a start with nothing to start it for says so', async () => {
    expect(await control({ came: 'nothing' }).control.control({ target: 'service', action: 'start' })).toEqual({ ok: false, error: 'nothing needs it' });
  });

  it('a restart the service refuses starts nothing', async () => {
    await run(() => ({ status: 409, body: { ok: false, error: 'it is in the middle of something' } }));
    const asked = control();
    expect(await asked.control.control({ target: 'service', action: 'restart' })).toEqual({ ok: false, error: 'it is in the middle of something' });
    expect(asked.start).not.toHaveBeenCalled();
  });
});

describe('serviceControlRequestOf', () => {
  it('accepts the calls that exist and nothing else', () => {
    expect(serviceControlRequestOf({ target: 'component', name: 'sync', action: 'stop' })).toEqual({ target: 'component', name: 'sync', action: 'stop' });
    expect(serviceControlRequestOf({ target: 'service', action: 'restart' })).toEqual({ target: 'service', action: 'restart' });
    expect(serviceControlRequestOf({ target: 'window', action: 'open' })).toEqual({ target: 'window', action: 'open' });
    for (const wrong of [{ target: 'component', action: 'stop' }, { target: 'component', name: '../x', action: 'stop' }, { target: 'component', name: 'sync', action: 'kill' }, { target: 'window', action: 'stop' }, null]) {
      expect(serviceControlRequestOf(wrong)).toBeNull();
    }
  });
});
