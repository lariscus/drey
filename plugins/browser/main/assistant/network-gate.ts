/**
 * The one way from the Assistant's tabs to the web: a proxy inside Drey, on this computer only. Chromium decides about
 * the requests it tells Drey of and looks every name up again itself; a service worker's socket, WebRTC and WebTransport
 * it tells nobody of. So all of them have to come through here, where each connection is checked
 * (`SiteGate`, the rule of `web_fetch`) and then made as `Onward` says.
 *
 * It answers only who has the password of this start. It keeps nothing, and what it refuses it does not explain.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import * as http from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import type { SitesCheck } from '../../../../shared/plugin-api/web-tabs.js';
import type { Onward, Reached } from './onward.js';

/** A page must not use up Drey's own process: so many connections, so large a head, so long without a byte. */
export interface GateLimits {
  readonly connections: number;
  readonly headBytes: number;
  readonly headMs: number;
  readonly connectMs: number;
  readonly idleMs: number;
}
const LIMITS: GateLimits = { connections: 128, headBytes: 32 * 1024, headMs: 10_000, connectMs: 15_000, idleMs: 5 * 60_000 };

export interface GateDeps {
  readonly check: SitesCheck;
  readonly onward: Pick<Onward, 'reach' | 'asked'>;
  /** It is not there any more although nobody closed it. */
  readonly died: () => void;
  readonly limits?: Partial<GateLimits>;
}

const HOST = '127.0.0.1';
const REALM = 'web';
/** Heads that are between the browser and this proxy, not for the site. */
const OWN_HEADS = new Set(['proxy-authorization', 'proxy-connection', 'connection', 'keep-alive', 'te', 'trailer', 'upgrade']);

const lineOf = (status: string, head = ''): string => `HTTP/1.1 ${status}\r\n${head}Content-Length: 0\r\nConnection: close\r\n\r\n`;
const ASKS = `Proxy-Authenticate: Basic realm="${REALM}"\r\n`;

export class NetworkGate {
  readonly username = 'drey';
  readonly password = randomBytes(32).toString('base64url');
  /** An address only the gate itself answers, so that the store can show its password once before a page asks. */
  readonly greeting = `http://${randomBytes(16).toString('hex')}.invalid/`;
  private readonly expected = Buffer.from(`Basic ${Buffer.from(`${this.username}:${this.password}`).toString('base64')}`);
  private readonly limits: GateLimits;
  private readonly server: http.Server;
  /** Both ends of every open connection: a tunnel is no longer the server's own once it stands. */
  private readonly open = new Set<Duplex>();
  private closed = false;

  constructor(private readonly deps: GateDeps) {
    this.limits = { ...LIMITS, ...deps.limits };
    const { headBytes, headMs, connections } = this.limits;
    this.server = http.createServer({ maxHeaderSize: headBytes, headersTimeout: headMs, connectionsCheckingInterval: Math.min(headMs, 5000) });
    this.server.maxConnections = connections;
    this.server.on('connection', (socket) => this.keep(socket));
    this.server.on('request', (request, response) => void this.request(request, response).catch(() => response.destroy()));
    this.server.on('connect', (request, socket, head) => void this.tunnel(request, socket, head).catch(() => socket.destroy()));
    this.server.on('clientError', (_error, socket) => socket.destroy());
    this.server.on('close', () => this.ended());
  }

  /** Rejects when it cannot listen: then nothing may be loaded. */
  async start(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.server.once('error', reject);
      this.server.listen(0, HOST, () => {
        this.server.removeListener('error', reject);
        this.server.on('error', () => {
          this.server.close();
          this.ended(); // `close` waits for the tunnels, which end here
        });
        resolve();
      });
    });
  }

  get port(): number {
    return (this.server.address() as AddressInfo).port;
  }

  /** Whether a question for a password comes from this proxy; never from a site. */
  isAskedBy(asking: { readonly isProxy: boolean; readonly host: string; readonly port: number }): boolean {
    return !this.closed && asking.isProxy && asking.host === HOST && asking.port === this.port;
  }

  close(): void {
    this.closed = true;
    this.server.close();
    this.end();
  }

  private ended(): void {
    this.end();
    if (!this.closed) {
      this.closed = true;
      this.deps.died();
    }
  }

  private end(): void {
    this.open.forEach((socket) => socket.destroy());
    this.open.clear();
  }

  private keep(socket: Duplex & Partial<Pick<Socket, 'setTimeout'>>): void {
    this.open.add(socket);
    socket.on('close', () => this.open.delete(socket));
    socket.on('error', () => socket.destroy());
    socket.setTimeout?.(this.limits.idleMs, () => socket.destroy());
  }

  private knows(request: http.IncomingMessage): boolean {
    const said = Buffer.from(request.headers['proxy-authorization'] ?? '');
    return said.length === this.expected.length && timingSafeEqual(said, this.expected);
  }

  /** The connection to a site; `closed` where nobody may go, `away` where nobody answers. */
  private async reach(address: string, tunnel: boolean): Promise<Reached | 'closed' | 'away'> {
    const ruling = await this.deps.check(address);
    if ('refused' in ruling || this.closed) {
      return 'closed';
    }
    const reached = await this.deps.onward.reach(ruling.pass, tunnel, this.limits.connectMs);
    if (reached === null || this.closed) {
      reached?.socket.destroy();
      return 'away';
    }
    this.keep(reached.socket);
    return reached;
  }

  /** `https:` and every socket of a page: from here on the bytes go through unread. */
  private async tunnel(request: http.IncomingMessage, client: Duplex, head: Buffer): Promise<void> {
    client.on('error', () => client.destroy());
    if (!this.knows(request)) {
      // i18n-ignore -- words of the protocol
      client.end(lineOf('407 Proxy Authentication Required', ASKS));
      return;
    }
    const reached = await this.reach(`https://${request.url ?? ''}/`, true);
    const site = typeof reached === 'string' ? null : reached.socket;
    if (site === null || client.destroyed) {
      site?.destroy();
      client.end(lineOf('403 Forbidden'));
      return;
    }
    client.on('close', () => site.destroy());
    site.on('close', () => client.destroy());
    // i18n-ignore -- words of the protocol
    client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
    site.write(head);
    site.pipe(client);
    client.pipe(site);
  }

  /** A page of plain `http:`. */
  private async request(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
    const address = request.url ?? '';
    if (!/^http:\/\//i.test(address)) {
      request.socket.destroy(); // nobody who uses a proxy asks like this
      return;
    }
    if (!this.knows(request)) {
      response.writeHead(407, { 'proxy-authenticate': `Basic realm="${REALM}"`, connection: 'close' }).end();
      return;
    }
    if (address === this.greeting) {
      response.writeHead(204).end();
      return;
    }
    await this.fetch(request, response);
  }

  private async fetch(request: http.IncomingMessage, response: http.ServerResponse): Promise<void> {
    const site = await this.reach(request.url ?? '', false);
    if (site === 'away') {
      response.destroy(); // an answer would look like one of the site
      return;
    }
    if (site === 'closed' || request.destroyed) {
      if (site !== 'closed') {
        site.socket.destroy();
      }
      response.writeHead(403, { connection: 'close' }).end();
      return;
    }
    this.forward(request, response, site);
  }

  private forward(request: http.IncomingMessage, response: http.ServerResponse, { socket: site, proxy }: Reached): void {
    response.on('close', () => site.destroy());
    const url = new URL(request.url ?? '');
    const headers = Object.fromEntries(Object.entries(request.headers).filter(([name]) => !OWN_HEADS.has(name)));
    const asked = http.request({
      method: request.method,
      path: `${proxy === null ? '' : url.origin}${url.pathname}${url.search}`,
      headers: { ...headers, host: url.host },
      setHost: false,
      maxHeaderSize: this.limits.headBytes * 2,
      createConnection: () => site,
    });
    asked.on('socket', (socket) => socket.resume()); // a connection from the door comes paused
    asked.on('error', () => response.destroy());
    const hasBody = 'content-length' in request.headers || 'transfer-encoding' in request.headers;
    asked.on('response', (answer) => {
      if (proxy !== null && answer.statusCode === 407 && this.deps.onward.asked(proxy, url.href) && !hasBody) {
        site.destroy();
        void this.fetch(request, response).catch(() => response.destroy());
        return;
      }
      try {
        this.pass(answer, response);
      } catch {
        this.refuse(response, site); // a head no server may write: Node throws at it, here in Drey's main process
      }
    });
    asked.on('upgrade', () => this.refuse(response, site));
    if (hasBody) {
      request.pipe(asked);
    } else {
      asked.end();
    }
  }

  /** Throws where the site's head cannot be written. */
  private pass(answer: http.IncomingMessage, response: http.ServerResponse): void {
    const status = answer.statusCode ?? 0;
    // A site that asks for the password of a proxy would make the browser forget the one of this gate, for every tab.
    if (status < 200 || status > 599 || status === 407 || 'proxy-authenticate' in answer.headers) {
      throw new Error('no-answer-of-a-site');
    }
    const heads = answer.rawHeaders.filter((_, at) => !OWN_HEADS.has((answer.rawHeaders[at - (at % 2)] ?? '').toLowerCase()));
    answer.on('error', () => response.destroy());
    response.writeHead(status, http.STATUS_CODES[status] ?? '', heads);
    answer.pipe(response);
  }

  private refuse(response: http.ServerResponse, site: Socket): void {
    site.destroy();
    if (response.headersSent) {
      response.destroy();
    } else {
      response.writeHead(502, { connection: 'close' }).end();
    }
  }
}
