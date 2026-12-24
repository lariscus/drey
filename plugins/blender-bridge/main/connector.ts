/**
 * The plugin's connector seam (req-638): everything above it — the tools,
 * the panels, Pia's turns — speaks to `BlenderConnector` only, so the
 * token add-on of req-640 can be a second implementation without a
 * rebuild of the rest. Today's one implementation drives *MCP for Blender*
 * over TCP.
 */
import { Socket } from 'node:net';
import { decodeReply, encodeRequest, type AddonCommand, type AddonReply } from '../shared/protocol';

export interface BlenderConnector {
  /** One command; rejects on a refused or broken connection or a timeout, resolves with the add-on's reply. */
  call(command: AddonCommand, params: Readonly<Record<string, unknown>>, timeoutMs: number): Promise<AddonReply>;
  /** Where it connects, for the panel's and Settings' lines. */
  readonly address: string;
}

export class ConnectorError extends Error {
  constructor(
    readonly kind: 'refused' | 'timeout' | 'closed',
    message: string,
  ) {
    super(message);
  }
}

/** A socket per command: the add-on handles one client at a time well, and nothing stays open between calls. */
export class McpForBlenderConnector implements BlenderConnector {
  /** One command at a time: the add-on queues on Blender's main thread anyway. */
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly host: string,
    private readonly port: number,
    private readonly log: (message: string) => void = () => undefined,
  ) {}

  get address(): string {
    return `${this.host}:${this.port}`;
  }

  call(command: AddonCommand, params: Readonly<Record<string, unknown>>, timeoutMs: number): Promise<AddonReply> {
    const run = (): Promise<AddonReply> => this.once(command, params, timeoutMs);
    const next = this.chain.then(run, run);
    this.chain = next.catch(() => undefined);
    return next;
  }

  private once(command: AddonCommand, params: Readonly<Record<string, unknown>>, timeoutMs: number): Promise<AddonReply> {
    return new Promise((resolve, reject) => {
      const socket = new Socket();
      const chunks: Buffer[] = [];
      let settled = false;
      const finish = (outcome: { reply: AddonReply } | { error: ConnectorError }): void => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        socket.destroy();
        if ('reply' in outcome) {
          resolve(outcome.reply);
        } else {
          this.log(`blender ${command}: ${outcome.error.message}`);
          reject(outcome.error);
        }
      };
      const timer = setTimeout(() => finish({ error: new ConnectorError('timeout', `no answer from ${this.address} within ${Math.round(timeoutMs / 1000)} s`) }), timeoutMs);
      socket.once('error', (error: NodeJS.ErrnoException) => {
        const refused = error.code === 'ECONNREFUSED' || error.code === 'ENOTFOUND' || error.code === 'EHOSTUNREACH';
        finish({ error: new ConnectorError(refused ? 'refused' : 'closed', refused ? `nothing answers on ${this.address}` : error.message) });
      });
      socket.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
        const reply = decodeReply(Buffer.concat(chunks));
        if (reply !== null) {
          finish({ reply });
        }
      });
      socket.once('close', () => finish({ error: new ConnectorError('closed', `${this.address} closed the connection before answering`) }));
      socket.connect(this.port, this.host, () => {
        socket.write(encodeRequest({ type: command, params }));
      });
    });
  }
}
