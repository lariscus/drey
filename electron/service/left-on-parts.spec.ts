import { writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AskOptions } from '../../shared/plugin-api';
import { DreyService } from './drey-service';
import type { PluginOfPart } from './plugin-of-part';
import type { ServiceLaunch } from './service-launch';
import { FakeService, fakeHome, fakePart } from './service.fake';

/** A service from before the start of a Drey in which the plugin of one of its parts is switched off. */
const OFF: PluginOfPart = { kind: 'off', id: 'tickets', name: 'Crew' };
const ENTRY = 'C:/plugins/tickets/part.js';
let place: ReturnType<typeof fakeHome>;
let running: FakeService;

beforeEach(() => {
  place = fakeHome();
  writeFileSync(path.join(place.home, 'config.json'), JSON.stringify({ 'service.enabled': true, 'service.autostart': true }));
});
afterEach(async () => {
  await running.end();
  place.end();
});

interface World {
  readonly parts?: readonly string[];
  readonly dreyClients?: number;
  readonly holds?: string | null;
  /** The states of its sessions; null: they cannot be counted. */
  readonly sessions?: readonly string[] | null;
  /** An older service: it does not say where its parts come from. */
  readonly old?: boolean;
}

/** The service as `world` says at the moment it is asked. */
async function service(world: () => World): Promise<void> {
  const { parts = ['crew'] } = world();
  running = await FakeService.start(place.home, { parts }, (route) => {
    const { dreyClients = 0, holds = null, sessions = [], old = false } = world();
    if (route === '/status?view=window') {
      return sessions === null ? { status: 500 } : { status: 200, body: { runs: sessions.map((state) => ({ state })) } };
    }
    const own = old ? {} : { parts: parts.map((id) => ({ id, entry: ENTRY, holds: id === 'crew' ? holds : null })) };
    return route === '/status' ? { status: 200, body: { ok: true, dreyClients, sleep: { sleep: holds === null && dreyClients === 0 }, ...own } } : undefined;
  });
  await running.sessionsOf('crew');
}

function drey({ answer = 1, whose = OFF as PluginOfPart, env = {}, ownsUserData = true } = {}) {
  const autostart = vi.fn<ServiceLaunch['autostart']>(async () => undefined);
  const launch: ServiceLaunch = { spawn: async () => null, autostart, autostartOwner: async () => 'ours' };
  const ask = vi.fn(async (_options: AskOptions) => answer);
  const text = (): string => '';
  const own = new DreyService({ entry: 'e.js', plugins: 'C:/plugins', partsReady: async () => undefined, foreign: text, newer: text, nothing: text, packaged: false, log: () => undefined, home: place.home, launch, env });
  const started = () => own.pluginsStarted({ pluginsUp: () => true, ownsUserData, pluginOf: () => whose, ask, t: (key, params) => `${key}${params === undefined ? '' : JSON.stringify(params)}` });
  return { own, started, ask, autostart };
}

describe('the part of a plugin that is switched off, at the start of Drey', () => {
  it('ends with the service when nobody needs it, without a question, and the start with Windows goes', async () => {
    await service(() => ({ sessions: ['done'] }));
    const { started, ask, autostart } = drey();
    await started();
    expect(running.routes()).toEqual(['/shutdown']);
    expect(running.calls[0]!.body).toEqual({});
    expect(ask).not.toHaveBeenCalled();
    expect(autostart).toHaveBeenCalledExactlyOnceWith(false, []);
  });

  it.each<[string, World, string]>([
    ['agents work', { sessions: ['running', 'starting', 'done'], holds: 'runner' }, 'service_quit.message{"count":2}'],
    ['work may start', { holds: 'runner' }, 'service_off.stays{"name":"Crew"}'],
    ['its sessions cannot be counted', { sessions: null }, 'service_off.stays{"name":"Crew"}'],
  ])('is never ended unasked while %s: Cancel leaves everything as it is', async (_what, world, message) => {
    await service(() => world);
    const { own, started, ask, autostart } = drey({ answer: 1 });
    await started();
    expect(ask.mock.calls).toEqual([[{ kind: 'question', message, detail: 'service_off.off{"name":"Crew"}', buttons: ['service_off.end', 'service_quit.cancel'], cancel: 1 }]]);
    expect(running.calls).toEqual([]);
    expect(autostart).not.toHaveBeenCalled();
    expect(await own.pluginsInService()).toEqual([{ pluginId: 'tickets', state: 'kept' }]);
  });

  it('ends with its work once he says so', async () => {
    await service(() => ({ sessions: ['running'] }));
    await drey({ answer: 0 }).started();
    expect(running.routes()).toEqual(['/shutdown']);
  });

  it('stays while another Drey is connected, with the start with Windows and the reason', async () => {
    await service(() => ({ dreyClients: 1 }));
    const { own, started, ask, autostart } = drey({ answer: 0 });
    await started();
    expect(running.calls).toEqual([]);
    expect(ask).not.toHaveBeenCalled();
    expect(autostart).not.toHaveBeenCalled();
    expect(await own.pluginsInService()).toEqual([{ pluginId: 'tickets', state: 'used' }]);
  });

  it('stays when another Drey came while he was asked', async () => {
    let dreyClients = 0;
    await service(() => ({ dreyClients, sessions: ['running'] }));
    const { started, ask } = drey();
    ask.mockImplementation(async () => ((dreyClients = 1), 0));
    await started();
    expect(running.calls).toEqual([]);
  });

  it('ends alone where the service runs another part', async () => {
    await service(() => ({ parts: ['crew', 'notes'] }));
    const { own, started, autostart } = drey();
    own.register(fakePart('notes'), 'notes');
    await started();
    expect(running.routes()).toEqual(['/parts/crew/end']);
    expect(autostart).not.toHaveBeenCalled();
  });

  it('is asked about when an older service does not say whose it is', async () => {
    await service(() => ({ old: true }));
    const { started, ask } = drey({ answer: 0 });
    await started();
    expect(ask.mock.calls[0]![0]).toMatchObject({ message: 'service_off.stays{"name":"crew"}', detail: 'service_off.unknown{"name":"crew"}' });
    expect(running.routes()).toEqual(['/shutdown']);
  });

  it("is left alone when it is another Drey's, or its plugin is on, in a second Drey, and in one without the service", async () => {
    await service(() => ({}));
    for (const over of [{ whose: { kind: 'foreign' } as const, ownsUserData: true }, { whose: { kind: 'on' } as const, ownsUserData: true }, { ownsUserData: false }, { env: { DREY_SERVICE: 'off' } }]) {
      const { started, ask } = drey(over);
      await started();
      expect(ask).not.toHaveBeenCalled();
    }
    expect(running.routes()).not.toContain('/shutdown');
  });
});

describe('what a plugin runs in the service until the restart', () => {
  it('is told with its work in its own words', async () => {
    await service(() => ({}));
    const { own } = drey();
    own.register(fakePart('crew', { work: async () => 2, words: { work: (count) => `${count} agents work.` } }), 'tickets');
    expect(await own.pluginsInService()).toEqual([{ pluginId: 'tickets', state: 'runs', work: 2, words: '2 agents work.' }]);
  });
});
