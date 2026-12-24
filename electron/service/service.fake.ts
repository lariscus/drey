import { mkdtempSync, rmSync } from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { SERVICE_LOCK_VERSION, removeServiceLock, writeServiceLock, type ServiceLock } from '../../packages/drey-service/src/service-lock';
import type { DreyServicePart } from './service-types';

/** A call to the control port of a fake service. */
export interface FakeCall {
  readonly route: string;
  readonly body: unknown;
  readonly token: string;
}

export interface FakeReply {
  readonly status: number;
  readonly body?: unknown;
}

/** A Drey Service of this process: its lock in the home and its control port. */
export class FakeService {
  readonly calls: FakeCall[] = [];
  private readonly held = new Set<http.ServerResponse>();
  private constructor(
    readonly lock: ServiceLock,
    private readonly server: http.Server,
  ) {}

  static async start(home: string, lock: Partial<ServiceLock> = {}, reply: (route: string, body: unknown) => FakeReply | undefined = () => undefined): Promise<FakeService> {
    const seen: { service: FakeService | null } = { service: null };
    const server = http.createServer((request, response) => void seen.service?.answer(request, response, reply));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const whole: ServiceLock = { version: SERVICE_LOCK_VERSION, pid: process.pid, build: 'b', startedAt: '2026-12-22T10:00:00.000Z', home, vaultPath: 'C:/work', port, token: 'secret', components: {}, ...lock };
    seen.service = new FakeService(whole, server);
    await writeServiceLock(home, whole);
    return seen.service;
  }

  /** Its control port answers for the sessions of the part too (`/status?view=window`). */
  async sessionsOf(id: string): Promise<void> {
    const { port, token, home } = this.lock;
    await writeServiceLock(home, { ...this.lock, partSessions: { [id]: { port, token } } });
  }

  routes(): readonly string[] {
    return this.calls.map(({ route }) => route);
  }

  /** How many Dreys hold a connection open. */
  get dreys(): number {
    return this.held.size;
  }

  /** It ends; `crash` leaves the lock behind. */
  async end(how: 'in order' | 'crash' = 'in order'): Promise<void> {
    if (how === 'in order') {
      await removeServiceLock(this.lock.home, this.lock.pid);
    }
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }

  private async answer(request: http.IncomingMessage, response: http.ServerResponse, reply: (route: string, body: unknown) => FakeReply | undefined): Promise<void> {
    const route = request.url ?? '';
    if (route === '/drey') {
      this.held.add(response);
      response.once('close', () => this.held.delete(response));
      response.writeHead(200).flushHeaders();
      return;
    }
    let text = '';
    for await (const chunk of request) {
      text += String(chunk);
    }
    const body: unknown = text === '' ? null : JSON.parse(text);
    if (request.method === 'POST') {
      this.calls.push({ route, body, token: request.headers.authorization ?? '' });
    }
    const { status, body: said } = (route === '/health' ? undefined : reply(route, body)) ?? { status: 200 };
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(said ?? { ok: status < 400 }), () => {
      if (route === '/shutdown' && status < 400) {
        void this.end();
      }
    });
  }
}

/** A part that needs a vault and connects to whatever runs. */
export function fakePart(id: string, over: Partial<DreyServicePart> = {}): DreyServicePart {
  return { id, entry: `C:/plugins/${id}/part.js`, prepare: async () => ({ vault: 'C:/work' }), connect: async () => undefined, ...over };
}

/** A folder for one spec's service. */
export function fakeHome(): { readonly home: string; readonly end: () => void } {
  const home = mkdtempSync(path.join(tmpdir(), 'drey-service-home-'));
  return { home, end: () => rmSync(home, { recursive: true, force: true, maxRetries: 3 }) };
}
