import { readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOOT_CLAIM_FILE } from '../../packages/drey-service/src/boot-claim';
import { FakeService, fakeHome, type FakeReply } from './service.fake';
import { ServiceHome } from './service-home';
import { ServicePreferences } from './service-prefs';

/** The owner's preferences for the service have one place, its settings file: the running service writes it, else Drey. */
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

const file = (): string => path.join(place.home, 'config.json');
const stored = (): Record<string, unknown> => JSON.parse(readFileSync(file(), 'utf8')) as Record<string, unknown>;

/** Another process that is there and wrote the marker. */
const BOOTING = 4242;

/** What a service does with a change: its own copy with the change in it goes to the file. */
function storing(route: string, body: unknown): FakeReply | undefined {
  if (route === '/settings') {
    writeFileSync(file(), JSON.stringify({ ...stored(), 'service.idleMinutes': (body as { idleMinutes: number }).idleMinutes }));
  }
  return undefined;
}

function preferences(waitMs = 10_000) {
  const autostart = vi.fn(async () => undefined);
  const write = { everyMs: 5, waitMs, probe: { alive: (pid: number) => pid === BOOTING, startMs: async () => null } };
  return { autostart, preferences: new ServicePreferences({ home: new ServiceHome(place.home, () => undefined, { write }), autostart, log: () => undefined }) };
}

describe('ServicePreferences', () => {
  it('without a service Drey writes the file and keeps what else is in it', async () => {
    writeFileSync(file(), JSON.stringify({ 'chat.model': 'm' }));
    const { preferences: prefs, autostart } = preferences();
    expect(await prefs.write({ enabled: true, idleMinutes: 30 })).toMatchObject({ prefs: { enabled: true, idleMinutes: 30 }, error: null });
    expect(stored()).toEqual({ 'chat.model': 'm', 'service.enabled': true, 'service.idleMinutes': 30 });
    expect(autostart).not.toHaveBeenCalled();
  });

  it('an invalid value is not stored', async () => {
    const { preferences: prefs } = preferences();
    await prefs.write({ idleMinutes: 20 });
    expect((await prefs.write({ idleMinutes: -4, heavySeats: 'many' })).prefs.idleMinutes).toBe(20);
    expect(stored()).toEqual({ 'service.idleMinutes': 20 });
  });

  it('switching the service off switches start with Windows off too', async () => {
    const { preferences: prefs, autostart } = preferences();
    await prefs.write({ enabled: true, autostart: true });
    expect(autostart).toHaveBeenLastCalledWith(true);
    expect(await prefs.write({ enabled: false })).toMatchObject({ prefs: { enabled: false, autostart: false } });
    expect(autostart).toHaveBeenLastCalledWith(false);
  });

  it('says that Windows did not take the start with it: from Drey, and from a running service', async () => {
    const { preferences: prefs, autostart } = preferences();
    autostart.mockRejectedValueOnce(new Error('access denied'));
    expect(await prefs.write({ autostart: false })).toMatchObject({ prefs: { autostart: false }, error: 'access denied' });
    service = await FakeService.start(place.home, {}, () => ({ status: 200, body: { ok: true, error: 'could not be removed' } }));
    expect((await prefs.write({ autostart: false })).error).toBe('could not be removed');
    expect(await prefs.take({ 'service.autostart': false })).toBe(true);
  });

  it('a running service writes its settings itself', async () => {
    service = await FakeService.start(place.home, {}, (route, body) => {
      if (route === '/settings') {
        writeFileSync(file(), JSON.stringify({ 'service.idleMinutes': (body as { idleMinutes: number }).idleMinutes }));
      }
      return undefined;
    });
    const { preferences: prefs, autostart } = preferences();
    expect((await prefs.write({ idleMinutes: 45 })).prefs.idleMinutes).toBe(45);
    expect(service.calls).toEqual([{ route: '/settings', body: { idleMinutes: 45 }, token: 'Bearer secret' }]);
    expect(autostart).not.toHaveBeenCalled();
  });

  it('a change the running service refuses, or does not know, is said with what still holds', async () => {
    writeFileSync(file(), JSON.stringify({ 'service.idleMinutes': 15 }));
    let reply: FakeReply = { status: 500, body: { error: 'disk full' } };
    service = await FakeService.start(place.home, {}, () => reply);
    const { preferences: prefs } = preferences();
    expect(await prefs.write({ idleMinutes: 45 })).toMatchObject({ prefs: { idleMinutes: 15 }, error: 'disk full' });
    reply = { status: 200 };
    expect((await prefs.write({ idleMinutes: 45 })).error).toContain('older version');
  });

  it('settings that cannot be read are said, not taken for the defaults', async () => {
    writeFileSync(file(), '{ broken');
    await expect(preferences().preferences.read()).rejects.toThrow();
  });
});

describe('the preferences a plugin kept before', () => {
  it('move once; without a running service they are the last choice, as an older Drey gave them to it at each start', async () => {
    writeFileSync(file(), JSON.stringify({ 'service.enabled': true, 'service.autostart': true, 'service.idleMinutes': 15 }));
    const { preferences: prefs, autostart } = preferences();
    expect(await prefs.take({ 'service.enabled': false, 'service.idleMinutes': 60, 'service.logLevel': 'nonsense', other: 1 })).toBe(true);
    expect(stored()).toEqual({ 'service.enabled': false, 'service.autostart': false, 'service.idleMinutes': 60 });
    expect(autostart).toHaveBeenCalledWith(false);
  });

  it('a running service is ahead in the two it switches itself, and stores the others', async () => {
    writeFileSync(file(), JSON.stringify({ 'service.enabled': true, 'service.idleMinutes': 15 }));
    service = await FakeService.start(place.home, {}, storing);
    expect(await preferences().preferences.take({ 'service.enabled': false, 'service.idleMinutes': 60 })).toBe(true);
    expect(service.calls.map(({ body }) => body)).toEqual([{ idleMinutes: 60 }]);
    expect(stored()).toMatchObject({ 'service.enabled': true });
  });

  it('are kept by the plugin while a running service did not take them', async () => {
    service = await FakeService.start(place.home, {}, () => ({ status: 404 }));
    expect(await preferences().preferences.take({ 'service.idleMinutes': 60 })).toBe(false);
  });
});

describe('a change while a service boots', () => {
  beforeEach(() => {
    writeFileSync(file(), JSON.stringify({ 'service.idleMinutes': 15 }));
    writeFileSync(path.join(place.home, BOOT_CLAIM_FILE), String(BOOTING));
  });

  it('waits for it and is given to it: the file it has read already is left alone', async () => {
    const { preferences: prefs } = preferences();
    const taken = prefs.take({ 'service.idleMinutes': 60 });
    const written = prefs.write({ idleMinutes: 45 });
    expect((await prefs.read()).idleMinutes).toBe(15);
    service = await FakeService.start(place.home, {}, storing);
    expect(await taken).toBe(true);
    expect((await written).prefs.idleMinutes).toBe(45);
    expect(service.calls.map(({ body }) => body)).toEqual([{ idleMinutes: 60 }, { idleMinutes: 45 }]);
  });

  it('has the time a quit gives it, once; without a change nothing is waited for', async () => {
    const { preferences: prefs } = preferences();
    expect(await prefs.finish(60_000)).toBe(true);
    const written = prefs.write({ idleMinutes: 45 });
    expect(await prefs.finish(1)).toBe(false);
    expect(await prefs.finish(60_000)).toBe(false);
    service = await FakeService.start(place.home, {}, storing);
    expect((await written).error).toBeNull();
    expect(await prefs.finish(1)).toBe(true);
  });

  it('is not confirmed when the service does not come up', async () => {
    expect(await preferences(1).preferences.take({ 'service.idleMinutes': 60 })).toBe(false);
    expect(stored()).toEqual({ 'service.idleMinutes': 15 });
  });
});
