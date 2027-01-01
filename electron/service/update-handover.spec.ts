import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ServiceHome } from './service-home';
import { FakeService, fakeHome, type FakeReply } from './service.fake';
import { UpdateHandover, type UpdateHandoverDeps, type UpdateQuestions } from './update-handover';

/** Before an update Drey Service hands over and is gone; what it says or does not say never cuts work off unasked. */
const [WAIT, ANYWAY, CANCEL] = [0, 1, 2];
const REFUSES: FakeReply = { status: 409, body: { ok: false, error: 'crew: a run is in its gate' } };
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

type Ask = UpdateQuestions['ask'];

function rig(ask: Ask, over: Partial<UpdateHandoverDeps> = {}) {
  const process = { runs: true };
  const start = vi.fn(async () => undefined);
  const update = new UpdateHandover({
    home: new ServiceHome(place.home, () => undefined),
    installedIn: 'C:/Programs/drey',
    ownFolder: 'C:/home/runtime',
    isSame: async (_service, next) => next === 'same',
    inTurn: (step) => step(),
    start,
    log: () => undefined,
    alive: () => process.runs,
    runsFrom: async () => true,
    patienceMs: 10_000,
    againMs: 1,
    ...over,
  });
  const asked = vi.fn(ask);
  return { update, process, start, asked, ready: (next: string | null = null) => update.makeReady({ ask: asked, t: (key) => key }, next) };
}

const inItsOwnFolder = async (_pid: number, folder: string): Promise<boolean> => folder === 'C:/home/runtime';
const never: Ask = () => Promise.reject(new Error('nobody is asked'));

describe('Drey Service before an update', () => {
  it('hands over, and the installer waits until its process is gone; no start comes between', async () => {
    service = await FakeService.start(place.home);
    const { update, process, start, ready } = rig(never);
    let end: string | null = null;
    const done = ready().then((said) => (end = said));
    await vi.waitFor(async () => expect(await new ServiceHome(place.home, () => undefined).lock()).toBeNull());
    expect(service.calls).toMatchObject([{ route: '/shutdown', body: { handover: true, reason: 'newer-build' } }]);
    expect(end).toBeNull();
    process.runs = false;
    await done;
    expect(end).toBe('gone');
    expect(update.holdsStart()).toBe(true);
    expect(start).not.toHaveBeenCalled();
  });

  it('nothing runs: nothing is waited for', async () => {
    expect(await rig(never).ready()).toBe('gone');
  });

  it("a service that is not this installation's is not touched, and may be started", async () => {
    service = await FakeService.start(place.home);
    const { update, ready } = rig(never, { runsFrom: async () => false });
    expect(await ready()).toBe('other');
    expect(service.calls).toEqual([]);
    expect(update.holdsStart()).toBe(false);
  });

  it('one in its own folder, the same in the new Drey, hears of the update and goes on; nobody is asked', async () => {
    service = await FakeService.start(place.home);
    const { update, start, ready } = rig(never, { runsFrom: inItsOwnFolder });
    expect(await ready('same')).toBe('stays');
    expect(service.routes()).toEqual(['/update']);
    expect(update.holdsStart()).toBe(true);
    expect(start).not.toHaveBeenCalled();
  });

  it('where an update ends no program, one that is another in the new Drey goes on too; nobody is asked', async () => {
    const { update, ready } = rig(never, { installedIn: null, endsNothing: true });
    expect(await ready('other')).toBe('gone');
    service = await FakeService.start(place.home);
    expect(await ready('other')).toBe('stays');
    expect(service.routes()).toEqual(['/update']);
    expect(update.holdsStart()).toBe(false);
  });

  it.each([['another in the new Drey', 'other', undefined], ['of a release that does not say', null, undefined], ['that does not know the call', 'same', { status: 404 }]] as const)('one in its own folder, %s, hands over', async (_name, next, reply) => {
    const { process, ready } = rig(never, { runsFrom: inItsOwnFolder });
    service = await FakeService.start(place.home, {}, (route) => (route === '/update' ? reply : ((process.runs = false), undefined)));
    expect(await ready(next)).toBe('gone');
    expect(service.routes().at(-1)).toBe('/shutdown');
  });

  it('a refusal is shown with its reason; Wait asks the service again until it can', async () => {
    let busy = true;
    const { process, asked, ready } = rig(async () => ((busy = false), WAIT));
    service = await FakeService.start(place.home, {}, () => (busy ? REFUSES : ((process.runs = false), undefined)));
    expect(await ready()).toBe('gone');
    expect(asked).toHaveBeenCalledOnce();
    expect(service.routes().length).toBeGreaterThan(1);
    expect(asked.mock.calls[0]![0].detail).toContain('crew: a run is in its gate');
  });

  it('a refusal: he installs anyway, or he cancels and the service serves on', async () => {
    service = await FakeService.start(place.home, {}, (route) => (route === '/shutdown' ? REFUSES : undefined));
    for (const [answer, end, holds] of [[ANYWAY, 'anyway', true], [CANCEL, 'cancelled', false]] as const) {
      const { update, start, ready } = rig(async () => answer);
      expect(await ready()).toBe(end);
      expect(update.holdsStart()).toBe(holds);
      expect(start).not.toHaveBeenCalled();
    }
  });

  it('one that takes its time: he is asked, and a service that left after all comes back when he cancels', async () => {
    service = await FakeService.start(place.home);
    const { start, asked, ready } = rig(async () => CANCEL, { patienceMs: 300 });
    expect(await ready()).toBe('cancelled');
    expect(asked.mock.calls[0]![0].detail).toContain('service_update.slow');
    await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
  });

  it('the question closes by itself once the service is gone', async () => {
    service = await FakeService.start(place.home);
    const { process, ready } = rig((_options, over) => new Promise((resolve) => {
      over.addEventListener('abort', () => resolve(CANCEL));
      process.runs = false;
    }), { patienceMs: 300 });
    expect(await ready()).toBe('gone');
  });
});
