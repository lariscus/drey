/**
 * A connection through the proxy of a network, logged in where that proxy asks for the Windows login. Node cannot give
 * that login, Chromium can. So Chromium itself asks for the site, through this door on this computer: the door hands
 * every byte between the two on, and once the proxy has let the request through it keeps the connection and drops
 * Chromium's side. It sees no password: what Windows answers a proxy with is good for that one connection.
 */
import { createServer, type AddressInfo, type Server, type Socket } from 'node:net';
import { openSocket } from './checked-connection.js';

/** Chromium, asked to send one request through the proxy at `127.0.0.1:port`. */
export interface Caller {
  ready(port: number): Promise<void>;
  /** `gaveUp`: it has an answer or an error, and will not try again. */
  ask(method: 'GET' | 'HEAD', url: string, gaveUp: () => void): { abort(): void };
}

/** Why there is no connection: nobody answers there, it wants a login Windows does not give, or it says no. */
export type NoDoor = 'unreachable' | 'login' | 'refused';

interface Wanted {
  readonly proxy: URL;
  /** Whether this answer of the proxy means that the connection is ready. */
  readonly isThrough: (status: number) => boolean;
}

/**
 * All who wait for the same words. Which of Chromium's connections belongs to which of them cannot be told, and need
 * not be: they are alike, so the first who waits takes the first that is ready.
 */
interface Queue extends Wanted {
  /** The last thing the proxy said, or that it is not there. */
  why: NoDoor;
  readonly waiting: Set<(got: Socket | NoDoor) => void>;
  readonly requests: Set<{ abort(): void }>;
}

const HOST = '127.0.0.1';
const HEAD_MOST = 64 * 1024;
const HEAD_END = '\r\n\r\n';

export class ProxyDoor {
  /** By the first words of the request Chromium will send. */
  private readonly queues = new Map<string, Queue>();
  private readonly open = new Set<Socket>();
  private server: Promise<Server> | null = null;
  private closed = false;

  constructor(
    private readonly caller: Caller,
    private readonly within: number,
  ) {}

  /** A tunnel to the host and port of `url`. */
  tunnel(proxy: string, url: URL): Promise<Socket | NoDoor> {
    const site = `${url.hostname}:${url.port || '443'}`;
    return this.through(`CONNECT ${site}`, 'GET', `https://${site}/`, { proxy: new URL(proxy), isThrough: (status) => status >= 200 && status < 300 });
  }

  /** A connection to the proxy itself that is logged in: a Windows login holds for the connection it was made on. */
  loggedIn(proxy: string, url: URL): Promise<Socket | NoDoor> {
    const site = `http://${url.host}/`;
    return this.through(`HEAD ${site}`, 'HEAD', site, { proxy: new URL(proxy), isThrough: (status) => status >= 200 && status !== 407 });
  }

  close(): void {
    this.closed = true;
    void this.server?.then((server) => server.close(), () => undefined);
    this.open.forEach((socket) => socket.destroy());
    this.queues.forEach((queue) => queue.waiting.forEach((done) => done('unreachable')));
  }

  private async through(words: string, method: 'GET' | 'HEAD', url: string, wanted: Wanted): Promise<Socket | NoDoor> {
    try {
      this.server ??= this.listen();
      await this.server;
    } catch {
      this.server = null;
      return 'unreachable';
    }
    if (this.closed) {
      return 'unreachable';
    }
    const queue = this.queues.get(words) ?? { ...wanted, why: 'refused', waiting: new Set(), requests: new Set() };
    this.queues.set(words, queue);
    return new Promise((resolve) => {
      const done = (got: Socket | NoDoor): void => {
        clearTimeout(late);
        queue.waiting.delete(done);
        resolve(got);
        if (queue.waiting.size === 0) {
          this.queues.delete(words);
          queue.requests.forEach((one) => one.abort());
        }
      };
      const late = setTimeout(() => done('unreachable'), this.within);
      queue.waiting.add(done);
      const request = this.caller.ask(method, url, () => {
        queue.requests.delete(request);
        if (queue.waiting.size > queue.requests.size) {
          [...queue.waiting].at(-1)?.(queue.why);
        }
      });
      queue.requests.add(request);
    });
  }

  private async listen(): Promise<Server> {
    const server = createServer((client) => {
      this.keep(client);
      this.meet(client);
    });
    await new Promise<void>((resolve, reject) => server.once('error', reject).listen(0, HOST, resolve));
    server.on('error', () => server.close());
    await this.caller.ready((server.address() as AddressInfo).port);
    return server;
  }

  private keep(socket: Socket): void {
    this.open.add(socket);
    socket.on('close', () => this.open.delete(socket));
    socket.on('error', () => socket.destroy());
  }

  /** Reads which request this is; one nobody waits for gets nothing. */
  private meet(client: Socket): void {
    let said = Buffer.alloc(0);
    const read = (data: Buffer): void => {
      said = Buffer.concat([said, data]);
      if (!said.includes(HEAD_END) && said.length < HEAD_MOST) {
        return;
      }
      client.off('data', read).pause();
      const [method, target] = said.toString('latin1', 0, said.indexOf('\r\n')).split(' ');
      const queue = this.queues.get(`${method} ${target}`);
      if (queue === undefined) {
        client.destroy();
      } else {
        void this.lead(client, said, queue);
      }
    };
    client.on('data', read);
  }

  private async lead(client: Socket, first: Buffer, queue: Queue): Promise<void> {
    const { protocol, hostname, port } = queue.proxy;
    // Another kind of proxy speaks no plain HTTP.
    const proxy = protocol === 'http:' ? await openSocket(hostname.replace(/^\[|\]$/g, ''), Number(port || 80), this.within) : null;
    if (proxy === null || client.destroyed || this.closed) {
      queue.why = 'unreachable';
      proxy?.destroy();
      client.destroy();
      return;
    }
    this.keep(proxy);
    client.on('close', () => proxy.destroy());
    proxy.on('close', () => client.destroy());
    this.listenFor(client, proxy, queue);
    proxy.write(first);
    client.resume();
  }

  /** Question and answer take turns here, so every answer of the proxy begins behind a question of Chromium's. */
  private listenFor(client: Socket, proxy: Socket, queue: Queue): void {
    let answer: Buffer | null = Buffer.alloc(0);
    client.on('data', (data) => {
      answer = Buffer.alloc(0);
      proxy.write(data);
    });
    const hear = (data: Buffer): void => {
      if (answer === null) {
        client.write(data);
        return;
      }
      answer = Buffer.concat([answer, data]);
      const end = answer.indexOf(HEAD_END);
      if (end < 0 && answer.length < HEAD_MOST) {
        return;
      }
      const status = Number(/^HTTP\/1\.[01] (\d{3})/.exec(answer.toString('latin1', 0, 12))?.[1] ?? 0);
      if (end >= 0 && queue.isThrough(status)) {
        proxy.off('data', hear).pause();
        this.hand(client, proxy, answer.subarray(end + HEAD_END.length), queue);
        return;
      }
      queue.why = status === 407 ? 'login' : 'refused';
      client.write(answer);
      answer = null;
    };
    proxy.on('data', hear);
  }

  private hand(client: Socket, proxy: Socket, rest: Buffer, queue: Queue): void {
    this.open.delete(proxy);
    proxy.removeAllListeners('close');
    client.removeAllListeners('close');
    if (rest.length > 0) {
      proxy.unshift(rest);
    }
    const [first] = queue.waiting;
    if (first === undefined) {
      proxy.destroy();
    } else {
      first(proxy);
    }
    client.destroy();
  }
}
