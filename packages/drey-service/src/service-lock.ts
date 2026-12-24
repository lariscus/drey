/**
 * `service.lock`: how Drey, the programs of the parts
 * and a terminal find Drey Service (req-164, ADR-0092). One file in the
 * service home (`~/.drey-engine`), rewritten whenever a component changes
 * state.
 *
 * The file carries bearer tokens, so it is written owner-only (0600) and
 * atomically (temp file + rename): a reader never sees half a record.
 */
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import type { ProcessMark } from './process-mark';
import type { ServiceComponentRow } from '../../../shared/plugin-api/service-part';
import { atomicReplace } from '../../../packages/workspace/src/atomic-note-write';

export const SERVICE_LOCK_FILE = 'service.lock';
export const SERVICE_LOCK_VERSION = 1;

/** A component's row, as the part that has it describes it. */
export type ComponentRecord = ServiceComponentRow;

/** `C` names the components for a reader that knows whose they are; the shell itself knows none by name. */
export interface ServiceLock<C extends string = string> {
  readonly version: number;
  readonly pid: number;
  /** The service's build stamp (`<builtAt>#<hash>`, the req-51 format over the service entry's closure). */
  readonly build: string;
  readonly startedAt: string;
  /** Linux: what tells the service's process from any other that gets its number. Absent elsewhere and on the lock of an older build. */
  readonly mark?: ProcessMark;
  readonly home: string;
  /** The vault the service was started for (`--vault`); empty when none of its parts needs one. */
  readonly vaultPath: string;
  /** The service control port (`/health`, `/status`, `/shutdown`, `/components/...`). */
  readonly port: number;
  /** The bearer token of the control port, and of every port a part opens for Drey. */
  readonly token: string;
  /** `service.enabled` (the owner's Q3 ruling): `background` outlives Drey, `with-drey` ends with it. Absent on a lock read before the mode was known. */
  readonly mode?: 'background' | 'with-drey';
  readonly components: Readonly<Record<C, ComponentRecord>>;
  /** The parts the service was started with, the failed ones too. Absent on the lock of a build before the parts. */
  readonly parts?: readonly string[];
  /** Where each part's sessions are asked for (`ServicePartSessions`), by its id; a part without any is not in it. */
  readonly partSessions?: Readonly<Record<string, { readonly port: number; readonly token: string }>>;
}

export function serviceLockPath(home: string): string {
  return path.join(home, SERVICE_LOCK_FILE);
}

/** The lock, or null when there is none or it is unreadable / not a service lock. */
export async function readServiceLock<C extends string = string>(home: string): Promise<ServiceLock<C> | null> {
  try {
    const parsed = JSON.parse(await fsp.readFile(serviceLockPath(home), 'utf8')) as Partial<ServiceLock<C>>;
    return isServiceLock(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function isServiceLock<C extends string>(value: Partial<ServiceLock<C>> | null | undefined): value is ServiceLock<C> {
  return (
    value !== null &&
    value !== undefined &&
    typeof value.pid === 'number' &&
    typeof value.port === 'number' &&
    typeof value.token === 'string' &&
    typeof value.vaultPath === 'string' &&
    typeof value.components === 'object' &&
    value.components !== null
  );
}

/** Writes the lock atomically and owner-only; throws when the rename stays refused (the caller writes it again). */
export async function writeServiceLock(home: string, lock: ServiceLock): Promise<void> {
  await atomicReplace(serviceLockPath(home), `${JSON.stringify(lock, null, 2)}\n`, { mode: 0o600 });
}

/** Removes the lock — only when it is still this process's (a successor may already have written its own). */
export async function removeServiceLock(home: string, pid: number): Promise<void> {
  const current = await readServiceLock(home);
  if (current === null || current.pid === pid) {
    await fsp.rm(serviceLockPath(home), { force: true });
  }
}

/** `GET /health` on the control port: true when the service answers with this token. */
export async function serviceAlive(lock: Pick<ServiceLock, 'port' | 'token'>, timeoutMs = 1_500): Promise<boolean> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(`http://127.0.0.1:${lock.port}/health`, {
      headers: { Authorization: `Bearer ${lock.token}` },
      signal: controller.signal,
    });
    clearTimeout(timer);
    return res.ok;
  } catch {
    return false;
  }
}
