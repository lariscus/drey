import { describe, expect, it, vi } from 'vitest';
import { ServiceLog, type LogSink } from '../service-log';
import { ComponentRoutes } from './component-routes';
import { DreyRoutes } from './drey-routes';
import { LifecycleRoutes, type ServiceLifecycle } from './lifecycle-routes';
import { LogRoutes } from './log-routes';
import { PartRoutes } from './part-routes';
import { fakeChannel, fakeRequest } from './route-context.fake';
import { prefEntriesOf } from '../shell-keys';
import { SettingsRoutes } from './settings-routes';
import { WindowRoutes } from './window-routes';

/**
 * The control port's route groups (req-164, req-165) over fakes: the
 * components of the parts, the log and its live
 * stream, the lifecycle (shutdown, the atomic restart), the settings and the
 * window.
 */
const NULL_SINK: LogSink = { write: () => undefined, flush: async () => undefined };

describe('POST /components/<name>/<action>', () => {
  const routes = new ComponentRoutes(async (component, action) =>
    component !== 'runner' ? null : action === 'start' ? { ok: true, record: { state: 'running', detail: null } } : { ok: false, error: 'busy' },
  );

  it("answers with the part's reply: 200 with its record, 409 with its reason", async () => {
    const start = fakeRequest('POST', '/components/runner/start');
    await routes.handle(start.ctx);
    expect(start.answer).toMatchObject({ status: 200, body: { ok: true, record: { state: 'running' } } });
    const stop = fakeRequest('POST', '/components/runner/stop');
    await routes.handle(stop.ctx);
    expect(stop.answer).toMatchObject({ status: 409, body: { ok: false, error: 'busy' } });
  });

  it('an unknown component or action is a 404; other routes pass', async () => {
    for (const path of ['/components/nobody/start', '/components/runner/explode']) {
      const bad = fakeRequest('POST', path);
      await routes.handle(bad.ctx);
      expect(bad.answer.status).toBe(404);
    }
    expect(await routes.handle(fakeRequest('GET', '/status').ctx)).toBe(false);
  });
});

describe('what the parts show', () => {
  const view = { rows: {} };
  const routes = new PartRoutes({
    views: async () => ({ notes: view }),
    choose: async (id, entry, confirmed) => (id !== 'notes' ? null : entry === 'pause' || confirmed ? { ok: true } : { ok: false, error: 'busy' }),
    end: async (id) => (id === 'notes' ? { ok: true } : id === 'last' ? { ok: false, error: 'the only one' } : null),
  });

  it('GET /view answers it by part', async () => {
    const asked = fakeRequest('GET', '/view');
    await routes.handle(asked.ctx);
    expect(asked.answer).toMatchObject({ status: 200, body: { ok: true, parts: { notes: view } } });
  });

  it.each([
    ['/parts/notes/choose', { entry: 'pause' }, 200],
    ['/parts/notes/choose', { entry: 'stop' }, 409],
    ['/parts/notes/choose', { entry: 'stop', confirmed: true }, 200],
    ['/parts/notes/choose', { entry: 'stop', confirmed: 'yes' }, 409],
    ['/parts/notes/choose', {}, 404],
    ['/parts/nobody/choose', { entry: 'pause' }, 404],
    ['/parts/notes/end', {}, 200],
    ['/parts/last/end', {}, 409],
    ['/parts/nobody/end', {}, 404],
  ])('POST %s with %j is a %i', async (path, body, status) => {
    const chosen = fakeRequest('POST', path, body);
    await routes.handle(chosen.ctx);
    expect(chosen.answer.status).toBe(status);
  });

  it('other routes pass', async () => {
    expect(await routes.handle(fakeRequest('GET', '/parts/notes/choose').ctx)).toBe(false);
  });
});

describe('the log routes', () => {
  it('GET /log answers the tail, optionally of one component', async () => {
    const log = new ServiceLog({ sink: NULL_SINK });
    log.log('runner', 'a');
    log.log('engine', 'b');
    const routes = new LogRoutes(log);
    const all = fakeRequest('GET', '/log?tail=10');
    await routes.handle(all.ctx);
    expect(all.answer.text?.split('\n')).toHaveLength(2);
    const one = fakeRequest('GET', '/log?component=engine');
    await routes.handle(one.ctx);
    expect(one.answer.text).toContain(' b');
    expect(one.answer.text).not.toContain(' a');
  });

  it('GET /log/stream sends every new line as an event until the client goes; closeAll ends the rest', async () => {
    vi.useFakeTimers();
    const log = new ServiceLog({ sink: NULL_SINK });
    const routes = new LogRoutes(log, 1000);
    const ch = fakeChannel();
    await routes.handle(fakeRequest('GET', '/log/stream', {}, ch).ctx);
    log.log('service', 'hello');
    expect(ch.written.join('')).toMatch(/event: log\ndata: ".*service +hello"\n\n/);
    vi.advanceTimersByTime(1000);
    expect(ch.written.at(-1)).toBe(': ping\n\n');
    ch.close();
    const count = ch.written.length;
    log.log('service', 'after');
    expect(ch.written).toHaveLength(count);
    const other = fakeChannel();
    await routes.handle(fakeRequest('GET', '/log/stream', {}, other).ctx);
    routes.closeAll();
    expect(other.ended).toBe(true);
    vi.useRealTimers();
  });
});

describe('GET /drey', () => {
  it('counts the Dreys and gives each a sign of life until it goes', async () => {
    vi.useFakeTimers();
    try {
      const routes = new DreyRoutes();
      const [one, two] = [fakeChannel(), fakeChannel()];
      await routes.handle(fakeRequest('GET', '/drey', {}, one).ctx);
      await routes.handle(fakeRequest('GET', '/drey', {}, two).ctx);
      expect(routes.count).toBe(2);
      vi.advanceTimersByTime(25_000);
      expect([one, two].map(({ written }) => written)).toEqual([[': here\n\n', ': ping\n\n'], [': here\n\n', ': ping\n\n']]);
      one.close();
      vi.advanceTimersByTime(25_000);
      expect([one.written.length, two.written.length]).toEqual([2, 3]);
      routes.closeAll();
      expect([routes.count, vi.getTimerCount()]).toEqual([0, 0]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('the lifecycle routes', () => {
  const lifecycle = (restart: { ok: true } | { ok: false; error: string }): ServiceLifecycle & { asked: string[] } => {
    const asked: string[] = [];
    return {
      asked,
      shutdown: async (r) => {
        asked.push(r.handover ? `handover:${r.reason ?? 'none'}` : 'shutdown');
        return { ok: true };
      },
      updateComes: (installer) => void asked.push(`update:${installer ?? 'none'}`),
      restart: async () => {
        asked.push('restart');
        return restart;
      },
      log: () => undefined,
    };
  };

  it('POST /restart is the atomic restart; a refused handover is a 409 with the reason', async () => {
    const ok = lifecycle({ ok: true });
    const a = fakeRequest('POST', '/restart');
    await new LifecycleRoutes(ok).handle(a.ctx);
    expect(a.answer.status).toBe(200);
    const refused = fakeRequest('POST', '/restart');
    await new LifecycleRoutes(lifecycle({ ok: false, error: 'T-0001 is in its gate' })).handle(refused.ctx);
    expect(refused.answer).toMatchObject({ status: 409, body: { error: 'T-0001 is in its gate' } });
  });

  it('POST /shutdown answers at once and leaves; with handover it waits for the verdict', async () => {
    const host = lifecycle({ ok: true });
    await new LifecycleRoutes(host).handle(fakeRequest('POST', '/shutdown').ctx);
    await new LifecycleRoutes(host).handle(fakeRequest('POST', '/shutdown', { handover: true }).ctx);
    // D-177: the asker's reason rides to the parts; what is no single word is dropped
    await new LifecycleRoutes(host).handle(fakeRequest('POST', '/shutdown', { handover: true, reason: 'crew-home' }).ctx);
    await new LifecycleRoutes(host).handle(fakeRequest('POST', '/shutdown', { handover: true, reason: 'a whim' }).ctx);
    expect(host.asked).toEqual(['shutdown', 'handover:none', 'handover:crew-home', 'handover:none']);
  });

  it('POST /update names the installer, or none when there is no process number', async () => {
    const host = lifecycle({ ok: true });
    for (const body of [{ installer: 7 }, {}, { installer: '7' }, { installer: -1 }]) {
      await new LifecycleRoutes(host).handle(fakeRequest('POST', '/update', body).ctx);
    }
    expect(host.asked).toEqual(['update:7', 'update:none', 'update:none', 'update:none']);
  });
});

describe('POST /settings', () => {
  it('hands the wish to the shell and answers what holds now', async () => {
    const asked: unknown[] = [];
    const r = fakeRequest('POST', '/settings', { autostart: true });
    await new SettingsRoutes({ change: async (raw) => (asked.push(raw), { mode: 'background', autostart: true }) }).handle(r.ctx);
    expect(asked).toEqual([{ autostart: true }]);
    expect(r.answer.body).toEqual({ ok: true, mode: 'background', autostart: true });
  });

  it('start with Windows on also switches the service on; what is unknown or not valid is dropped', () => {
    expect(Object.fromEntries(prefEntriesOf({ autostart: true }))).toEqual({ 'service.autostart': true, 'service.enabled': true });
    expect(Object.fromEntries(prefEntriesOf({ enabled: false, idleMinutes: -1, x: 1 }))).toEqual({ 'service.enabled': false, 'service.autostart': false });
  });
});

describe('POST /window/open', () => {
  it('opens the window, or answers why not', async () => {
    const ok = fakeRequest('POST', '/window/open');
    await new WindowRoutes({ open: () => ({ ok: true }) }).handle(ok.ctx);
    expect(ok.answer.status).toBe(200);
    const no = fakeRequest('POST', '/window/open');
    await new WindowRoutes({ open: () => ({ ok: false, error: 'stopping' }) }).handle(no.ctx);
    expect(no.answer.status).toBe(409);
  });
});
