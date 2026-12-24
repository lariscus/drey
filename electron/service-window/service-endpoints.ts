/**
 * Where the service and its sessions listen, read from `service.lock`
 * (req-164) every time it is asked — a restart moves every port. The
 * tokens stay in the window's main process; the renderer never sees them.
 */
import * as path from 'node:path';

export interface Endpoint {
  readonly port: number;
  readonly token: string;
}

export interface ServiceEndpointSet {
  readonly pid: number;
  readonly control: Endpoint;
  /** Where each part's sessions are asked for (`ServicePartSessions`), by its id. */
  readonly sessions: Readonly<Record<string, Endpoint>>;
}

interface LockShape {
  readonly pid?: unknown;
  readonly port?: unknown;
  readonly token?: unknown;
  readonly partSessions?: unknown;
}

const isPort = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0;

/** By part; what is no endpoint is left out. */
function sessionsOf(raw: unknown): Readonly<Record<string, Endpoint>> {
  const rows = Object.entries((typeof raw === 'object' && raw !== null ? raw : {}) as Readonly<Record<string, { readonly port?: unknown; readonly token?: unknown } | null>>);
  return Object.fromEntries(rows.flatMap(([part, row]) => (isPort(row?.port) && typeof row?.token === 'string' ? [[part, { port: row.port, token: row.token }] as const] : [])));
}

/** The endpoints of a parsed lock; null for anything that is not one. */
export function endpointsOfLock(raw: unknown): ServiceEndpointSet | null {
  const lock = (typeof raw === 'object' && raw !== null ? raw : {}) as LockShape;
  if (!isPort(lock.port) || typeof lock.token !== 'string' || typeof lock.pid !== 'number') {
    return null;
  }
  return { pid: lock.pid, control: { port: lock.port, token: lock.token }, sessions: sessionsOf(lock.partSessions) };
}

export class ServiceEndpoints {
  constructor(
    private readonly home: string,
    private readonly readText: (file: string) => Promise<string>,
  ) {}

  /** The lock's endpoints now; null while no service holds the home. */
  async read(): Promise<ServiceEndpointSet | null> {
    try {
      return endpointsOfLock(JSON.parse(await this.readText(path.join(this.home, 'service.lock'))) as unknown);
    } catch {
      return null;
    }
  }
}
