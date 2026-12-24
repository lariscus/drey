import type { PluginServicePart } from '../../shared/plugin-api';
import type { ServiceLock } from '../../packages/drey-service/src/service-lock';

export type Log = (message: string, level?: 'info' | 'warn' | 'error') => void;

export type Reply = { readonly ok: true } | { readonly ok: false; readonly error: string };

/** A part as Drey starts it; one built into Drey's own service entry has no file of its own. */
export type DreyServicePart = Omit<PluginServicePart, 'entry'> & { readonly entry: string | null };

/** What came of a start for each part, by its id. */
export type StartOutcome = 'ready' | 'nothing' | Error;

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const errorOf = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

/** Why the service runs without the part, or null when it runs with it. A failed part has a row under its own id. */
export function missingIn(service: ServiceLock, id: string): string | null {
  if (service.parts !== undefined && !service.parts.includes(id)) {
    return `Drey Service runs without its part "${id}"`;
  }
  const row = service.components[id];
  return row?.state === 'failed' ? (row.detail ?? `the part "${id}" did not start`) : null;
}

/** Which process a lock names: the token outlives a restart and a port may come again, so neither tells two apart. */
export const identityOf = (service: Pick<ServiceLock, 'pid' | 'startedAt'>): string => `${service.pid}@${service.startedAt}`;
