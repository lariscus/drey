import { timingSafeEqual } from 'node:crypto';
import { createServer, type Server, type Socket } from 'node:net';
import type { PtySpawner } from '../pty-host/pty-port';
import { ServedHost, type HostClient } from './served-host';
import { HOST_PROTOCOL, onLines, sendLine, type FromHost, type HostHello } from './wire';

/** How often the host looks whether anybody is connected. Counted in looks, so that a sleeping computer does not count. */
const LOOK_MS = 30_000;
/**
 * After so many looks without a service and without a Drey it ends its terminals: ten minutes, in which an update is
 * installed or a service comes again. Past that nothing on the screen shows them, and nobody could end them.
 */
const LOOKS_ALONE = 20;
/** A host that nobody uses is not worth its memory. Two looks, because the Drey it was started for may just be on its way. */
const LOOKS_UNUSED = 2;
/** The last words, the exit codes of the terminals, may take this long to leave; then the process ends without them. */
const LAST_WORDS_MS = 1_000;

export interface HostServerDeps {
  readonly address: string;
  readonly key: string;
  readonly spawner: PtySpawner;
  /** The process ends. */
  readonly exit: () => void;
  readonly lookMs?: number;
}

/** The pipe of the terminal host: who says the key first is let in, as a Drey or as the service. */
export class HostServer {
  private readonly startedAt = Date.now();
  private readonly host: ServedHost;
  private readonly server: Server;
  private readonly sockets = new Set<Socket>();
  private alone = 0;
  private unused = 0;
  private ending: Promise<void> | null = null;

  constructor(private readonly deps: HostServerDeps) {
    this.host = new ServedHost({ spawner: deps.spawner, unused: () => void this.end() });
    this.server = createServer((socket) => this.greet(socket));
  }

  async listen(): Promise<void> {
    await new Promise<void>((resolve, reject) => this.server.once('error', reject).listen(this.deps.address, resolve));
    setInterval(() => this.look(), this.deps.lookMs ?? LOOK_MS).unref();
  }

  /** Ends every terminal, then the process. */
  end(): Promise<void> {
    return (this.ending ??= this.host
      .end()
      .then(() => this.lastWords())
      .finally(() => this.deps.exit()));
  }

  private async lastWords(): Promise<void> {
    const said = Promise.all([...this.sockets].map((socket) => new Promise<void>((resolve) => socket.end(resolve))));
    await Promise.race([said, new Promise((resolve) => setTimeout(resolve, LAST_WORDS_MS))]);
  }

  private look(): void {
    this.alone = this.host.connected ? 0 : this.alone + 1;
    this.unused = this.host.used ? 0 : this.unused + 1;
    if (this.alone >= LOOKS_ALONE || this.unused >= LOOKS_UNUSED) {
      void this.end();
    }
  }

  private greet(socket: Socket): void {
    const client: HostClient = { send: (message: FromHost) => sendLine(socket, message) };
    let role: HostHello['role'] | null = null;
    this.sockets.add(socket);
    socket.on('error', () => undefined); // its close follows
    socket.on('close', () => {
      this.sockets.delete(socket);
      if (role !== null) {
        this.host.left(client);
      }
    });
    onLines(socket, (message) => {
      if (role !== null) {
        this.hear(role, client, message);
      } else if (this.ending === null && this.knows(message)) {
        role = message.role;
        const found = message.role === 'drey' ? this.host.drey(client, message.owner) : { sessions: [], states: [] };
        client.send({ type: 'welcome', protocol: HOST_PROTOCOL, startedAt: this.startedAt, ...found });
        if (message.role === 'service') {
          this.host.service(client);
        }
      } else {
        socket.destroy();
      }
    });
  }

  private hear(role: HostHello['role'], client: HostClient, message: { readonly type?: unknown }): void {
    if (role === 'drey') {
      this.host.hear(client, message);
    } else if (message.type === 'farewell') {
      this.host.farewell();
    } else if (message.type === 'shutdown') {
      void this.end();
    }
  }

  private knows(message: { readonly type?: unknown }): message is HostHello {
    const { type, key, role, owner } = message as Partial<Record<'type' | 'key' | 'role' | 'owner', unknown>>;
    if (type !== 'hello' || typeof key !== 'string' || !(role === 'service' || (role === 'drey' && typeof owner === 'string'))) {
      return false;
    }
    const [said, own] = [Buffer.from(key), Buffer.from(this.deps.key)];
    return said.length === own.length && timingSafeEqual(said, own);
  }
}
