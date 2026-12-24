/**
 * req-1012: the launcher's view of Drey Service, the way Drey itself asks it (`electron/service/service-control.ts`,
 * `fleet-client.ts`): `service.lock` in the engine home, `GET /health` on its control port, the Crew runner's
 * `GET /status` for the live runs, and `POST /shutdown` without handover to stop it cleanly (its live runs are
 * stopped first, like the owner's quit). The lock's tokens are used for these calls and never printed.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** `detached`: the agent outlived the runner that started it, and works on. */
const LIVE_RUN_STATES = new Set(['starting', 'running', 'stopping', 'detached']);

export class LiveService {
  constructor(engineHome, fetchImpl = fetch) {
    this.engineHome = engineHome;
    this.fetch = fetchImpl;
  }

  lock() {
    try {
      const lock = JSON.parse(readFileSync(path.join(this.engineHome, 'service.lock'), 'utf8'));
      return typeof lock?.port === 'number' && typeof lock?.token === 'string' ? lock : null;
    } catch {
      return null;
    }
  }

  async alive(lock, timeoutMs = 1500) {
    try {
      const res = await this.fetch(`http://127.0.0.1:${lock.port}/health`, { headers: { Authorization: `Bearer ${lock.token}` }, signal: AbortSignal.timeout(timeoutMs) });
      return res.ok;
    } catch {
      return false;
    }
  }

  /** The live service: its pid, build stamp and mode (`background` outlives Drey, `with-drey` follows it), or null. */
  async live() {
    const lock = this.lock();
    return lock !== null && (await this.alive(lock)) ? { pid: lock.pid, build: lock.build, mode: lock.mode ?? null } : null;
  }

  /** The live runs, named `<ticket> · <run id>`; empty while the runner sleeps. Throws when the runner does not answer. */
  async liveRuns() {
    const runner = this.lock()?.components?.runner;
    if (runner?.port === undefined || runner.state !== 'running') {
      return [];
    }
    const res = await this.fetch(`http://127.0.0.1:${runner.port}/status`, { headers: { Authorization: `Bearer ${runner.token ?? ''}` }, signal: AbortSignal.timeout(5000) });
    if (!res.ok) {
      throw new Error(`the Crew runner answered ${res.status}`);
    }
    const body = await res.json();
    const ids = new Set();
    for (const run of body.runs ?? []) {
      if (LIVE_RUN_STATES.has(run.state)) {
        ids.add(`${run.ticketId ?? '?'} · ${run.id}`);
      }
    }
    return [...ids];
  }

  /** Asks the service to leave and waits until it is gone (30 s); false when it still answers. */
  async shutdown(sleep) {
    const lock = this.lock();
    if (lock === null || !(await this.alive(lock))) {
      return true;
    }
    await this.fetch(`http://127.0.0.1:${lock.port}/shutdown`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${lock.token}`, 'content-type': 'application/json' },
      body: '{}',
    }).catch(() => undefined);
    for (let waited = 0; waited < 30_000; waited += 250) {
      if (!(await this.alive(lock, 500))) {
        return true;
      }
      await sleep(250);
    }
    return false;
  }
}
