import { readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DreyService } from './drey-service';
import { FakeService, fakeHome, fakePart } from './service.fake';
import type { AutostartOwner } from '../../packages/drey-service/src/autostart-owner';
import type { ServiceLaunch } from './service-launch';

/** The start with Windows ends with the last plugin that brings a part. The registry is never reached: `launch` stands in. */
let place: ReturnType<typeof fakeHome>;
let running: FakeService | null;
const file = (): string => path.join(place.home, 'config.json');
const stored = (): Record<string, unknown> => JSON.parse(readFileSync(file(), 'utf8')) as Record<string, unknown>;
const ALL_UP: Parameters<DreyService['pluginsStarted']>[0] = { pluginsUp: () => true, ownsUserData: true, pluginOf: () => ({ kind: 'on' }), ask: () => Promise.reject(new Error('no question here')), t: (key) => key };
const ON = { 'service.enabled': true, 'service.autostart': true };

beforeEach(() => {
  place = fakeHome();
  running = null;
  writeFileSync(file(), JSON.stringify(ON));
});
afterEach(async () => {
  await running?.end();
  place.end();
});

function drey({ owner = 'ours' as AutostartOwner, env = {} } = {}) {
  const autostart = vi.fn<ServiceLaunch['autostart']>(async () => undefined);
  const launch: ServiceLaunch = { spawn: async () => null, autostart, autostartOwner: async () => owner };
  const log: string[] = [];
  const text = (): string => '';
  const service = new DreyService({ entry: 'e.js', plugins: 'C:/plugins', partsReady: async () => undefined, foreign: text, newer: text, nothing: text, packaged: false, log: (line) => log.push(line), home: place.home, launch, env });
  return { service, autostart, log };
}

describe('the start with Windows, after the plugins of a start', () => {
  it('goes when no plugin brings a part that needs it, with the preference: a plugin that comes back does not bring it back', async () => {
    const { service, autostart } = drey();
    service.register(fakePart('terminal', { startsWithWindows: false }));
    await service.pluginsStarted(ALL_UP);
    expect(autostart).toHaveBeenCalledExactlyOnceWith(false, [expect.objectContaining({ id: 'terminal' })]);
    expect(stored()).toEqual({ ...ON, 'service.autostart': false });
  });

  it('stays while a plugin brings one, also one with a stand-in, and while a plugin did not start', async () => {
    const { service, autostart } = drey();
    await service.pluginsStarted({ ...ALL_UP, pluginsUp: () => false });
    const { end } = service.register(fakePart('notes'));
    await service.pluginsStarted(ALL_UP);
    expect(autostart).not.toHaveBeenCalled();
    expect(stored()).toEqual(ON);
    end();
    await service.pluginsStarted(ALL_UP);
    expect(autostart).toHaveBeenCalledOnce();
  });

  it("stays when it is another Drey's, and in a Drey that has nothing to do with the service", async () => {
    for (const { service, autostart } of [drey({ owner: 'other' }), drey({ env: { DREY_SERVICE: 'off' } })]) {
      await service.pluginsStarted(ALL_UP);
      expect(autostart).not.toHaveBeenCalled();
    }
    expect(stored()).toEqual(ON);
  });

  it('stays in a second Drey on the same data', async () => {
    const { service, autostart } = drey();
    await service.pluginsStarted({ ...ALL_UP, ownsUserData: false });
    expect(autostart).not.toHaveBeenCalled();
    expect(stored()).toEqual(ON);
  });

  it('goes when what it starts is gone from the disk, but not from under a service that still runs', async () => {
    running = await FakeService.start(place.home);
    await drey({ owner: 'gone' }).service.pluginsStarted(ALL_UP);
    expect(running.calls).toEqual([]);
    await running.end();
    running = null;
    const { service, autostart } = drey({ owner: 'gone' });
    await service.pluginsStarted(ALL_UP);
    expect(autostart).toHaveBeenCalledExactlyOnceWith(false, []);
  });

  it('is taken away by the service itself while one runs', async () => {
    running = await FakeService.start(place.home, {}, (route) => {
      if (route === '/settings') writeFileSync(file(), JSON.stringify({ ...ON, 'service.autostart': false }));
      return undefined;
    });
    const { service, autostart } = drey();
    await service.pluginsStarted(ALL_UP);
    expect(running.calls.map(({ route, body }) => [route, body])).toEqual([['/settings', { autostart: false }]]);
    expect(autostart).not.toHaveBeenCalled();
  });

  it('is tried again at the next start when Windows kept it', async () => {
    const { service, autostart, log } = drey();
    autostart.mockRejectedValueOnce(new Error('access denied'));
    await service.pluginsStarted(ALL_UP);
    expect(log.join()).toContain('access denied');
    expect(log.join()).not.toContain('no longer starts');
    await service.pluginsStarted(ALL_UP);
    expect(autostart).toHaveBeenCalledTimes(2);
  });

  it('that a service without its files ended already does not come back either; one never asked for writes nothing', async () => {
    await drey({ owner: 'none' }).service.pluginsStarted(ALL_UP);
    expect(stored()).toMatchObject({ 'service.autostart': false });
    const { service, autostart } = drey({ owner: 'none' });
    await service.pluginsStarted(ALL_UP);
    expect(autostart).not.toHaveBeenCalled();
  });

  it('is not judged when the settings cannot be read', async () => {
    writeFileSync(file(), '{ broken');
    const { service, log } = drey({ owner: 'none' });
    await service.pluginsStarted(ALL_UP);
    expect(log.join()).toContain('was not taken away');
  });
});
