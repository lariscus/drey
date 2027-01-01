import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { meetHost } from '../../../plugins/terminal/main/service-host/host-link';
import { partFolderIn, readHostRecord } from '../../../plugins/terminal/main/service-host/host-record';
import { alive, commandLineOf, isEngineCommandLine } from '../engine-sweep';

/** The home this worker started with: the real one, never handed to the app. */
const SUITE_HOME = process.env['USERPROFILE'] ?? process.env['HOME'] ?? '';

/**
 * The home a launch runs under. Drey Service is one process per user
 * (`~/.drey-engine/service.lock`, adopted by every Drey that starts), so a
 * shared home would hand a test the owner's live engine and board, or the
 * engine an earlier test left behind with another vault. A spec that sets
 * `process.env.USERPROFILE` keeps its home for its whole file (it removes
 * it in `afterAll`, so a removed one is a previous spec's, not this one's);
 * every other launch gets a fresh home of its own.
 */
export function launchHome(): { readonly home: string; readonly ownedByFixture: boolean } {
  const current = process.env['USERPROFILE'] ?? process.env['HOME'] ?? '';
  if (current !== SUITE_HOME && fs.existsSync(current)) {
    return { home: current, ownedByFixture: false };
  }
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'drey-e2e-home-'));
  // Windows programs take it for there: every real home has it.
  fs.mkdirSync(path.join(home, 'AppData', 'Local'), { recursive: true });
  return { home, ownedByFixture: true };
}

interface Lock {
  readonly pid?: number;
  readonly port?: number;
  readonly token?: string;
}

/** Whether a service answers with the lock's password: then the lock's number is still its own. */
async function answers({ port, token }: Lock): Promise<boolean> {
  try {
    return (await fetch(`http://127.0.0.1:${port}/health`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(1_500) })).ok;
  } catch {
    return false;
  }
}

/**
 * Stops the Drey Service a launch under `home` started (req-164: engine and
 * Crew runner in one process); it outlives Drey by design. `engine.lock` is
 * the pre-service name, read for a home an older build left. A service that died leaves its lock, and its pid may
 * belong to another program by now: it is ended only when it answers with the lock's password or its command line names
 * the home.
 */
export async function stopEngineOf(home: string, stopped: Set<number> = new Set()): Promise<void> {
  for (const name of ['service.lock', 'engine.lock']) {
    try {
      const lock = JSON.parse(fs.readFileSync(path.join(home, '.drey-engine', name), 'utf8')) as Lock;
      // Each pid once: a killed service leaves its lock, and its pid may belong to another process by now.
      if (typeof lock.pid === 'number' && !stopped.has(lock.pid)) {
        stopped.add(lock.pid);
        if (alive(lock.pid) && ((await answers(lock)) || isEngineCommandLine(commandLineOf(lock.pid), home))) {
          process.kill(lock.pid);
        }
      }
    } catch {
      // no service was started, or it is already gone
    }
  }
}

/** Ends the host of the terminals that outlive Drey, which a launch under `home` left: a killed service ends nothing. */
export async function stopTerminalsOf(home: string): Promise<void> {
  const record = await readHostRecord(partFolderIn(path.join(home, '.drey-engine')));
  const link = record === null ? null : await meetHost(record, { role: 'service' });
  if (link !== null) {
    const ended = new Promise<void>((resolve) => link.onClose(() => resolve()));
    link.send({ type: 'shutdown' });
    await ended;
  }
}
