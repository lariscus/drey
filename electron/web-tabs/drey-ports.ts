/**
 * The ports Drey's own pages and doors answer on now: Mission Control and whatever else Drey Service serves, and the
 * door for programs over MCP. A tab that shows one of them is never read, for it can hold every note and every ticket.
 */
import { promises as fsp } from 'node:fs';
import { readServiceLock, serviceLockPath } from '../../packages/drey-service/src/service-lock';

/** Null when a service may run and its ports cannot be learnt. */
export async function dreyPorts(serviceHome: string, own: readonly (number | null)[]): Promise<ReadonlySet<number> | null> {
  const lock = await readServiceLock(serviceHome);
  if (lock === null && !(await isMissing(serviceLockPath(serviceHome)))) {
    return null;
  }
  const served = lock === null ? [] : [lock.port, ...Object.values(lock.components).map(({ port }) => port), ...Object.values(lock.partSessions ?? {}).map(({ port }) => port)];
  return new Set([...own, ...served].filter((port): port is number => typeof port === 'number'));
}

const isMissing = (file: string): Promise<boolean> =>
  fsp.stat(file).then(
    () => false,
    (error: NodeJS.ErrnoException) => error.code === 'ENOENT',
  );
