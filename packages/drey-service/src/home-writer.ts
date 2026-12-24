import { promises as fsp } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { claimBoot, machineProbe, releaseBoot, stillThere, type ClaimProbe } from './boot-claim';
import { readServiceLock, serviceAlive, type ServiceLock } from './service-lock';

/** Above the limit for a part's start: a service that boots has its lock by then, or never. */
const BOOT_WAIT_MS = 120_000;
const LOOK_EVERY_MS = 500;

export interface HomeWrite<T> {
  /** A service runs: it writes its settings itself. */
  readonly running: (service: ServiceLock) => Promise<T>;
  /** None runs, and none can start before this is done. */
  readonly stopped: () => Promise<T>;
}

export interface HomeWriteOptions {
  readonly probe?: ClaimProbe;
  readonly waitMs?: number;
  readonly everyMs?: number;
}

/**
 * Changes the settings of a service home from outside the service. A service that boots has read its file and has no
 * lock yet: what is written then, its next write puts back. So without a service the change is made under the boot
 * claim, and one that boots is waited for. So is one that runs and does not answer now: it still writes its copy.
 * Null when neither answered in time. One call at a time in one process: the claim tells processes apart.
 */
export async function writeToHome<T>(home: string, { running, stopped }: HomeWrite<T>, { probe = machineProbe(home), waitMs = BOOT_WAIT_MS, everyMs = LOOK_EVERY_MS }: HomeWriteOptions = {}): Promise<T | null> {
  await fsp.mkdir(home, { recursive: true });
  const deadline = Date.now() + waitMs;
  for (;;) {
    const service = await serviceIn(home, probe);
    if (service !== null && service !== 'silent') {
      return running(service);
    }
    if (service === null && (await claimBoot(home, probe))) {
      try {
        if ((await serviceIn(home, probe)) === null) {
          return await stopped();
        }
      } finally {
        releaseBoot(home);
      }
    }
    if (Date.now() > deadline) {
      return null;
    }
    await pause(everyMs);
  }
}

/** The service of the home when it answers; `silent` when it does not and its process is still there; null when there is none. */
async function serviceIn(home: string, probe: ClaimProbe): Promise<ServiceLock | 'silent' | null> {
  const lock = await readServiceLock(home);
  if (lock === null || (await serviceAlive(lock))) {
    return lock;
  }
  return (await stillThere(lock.pid, Date.parse(lock.startedAt), probe, lock.mark)) ? 'silent' : null;
}
