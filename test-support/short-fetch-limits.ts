/**
 * Spec-only: Node's two `fetch` limits (300 s of silence before the headers, and between two chunks) shortened for
 * every request of this process, and a local model server that stays silent until told. A plain `fetch` beside the
 * request under test shows that the limit has passed, so no spec waits for a clock.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

const NAMES = ['undici.globalDispatcher.1', 'undici.globalDispatcher.2'].map((name) => Symbol.for(name));
const LIMIT_MS = 50;

type Slots = Record<symbol, { readonly constructor: new (options: object) => unknown } | undefined>;

/** Shortens both limits; the returned function puts Node's own back. */
export async function shortenFetchLimits(): Promise<() => void> {
  await fetch('data:,').catch(() => undefined); // Node sets its dispatcher when `fetch` first runs
  const slots = globalThis as unknown as Slots;
  const before = NAMES.map((name) => slots[name]);
  const Agent = before.find((agent) => agent !== undefined)!.constructor;
  const short = new Agent({ headersTimeout: LIMIT_MS, bodyTimeout: LIMIT_MS }) as Slots[symbol];
  NAMES.forEach((name) => (slots[name] = short));
  return () => NAMES.forEach((name, at) => (slots[name] = before[at]));
}

/** Where the server falls silent: before the headers, or after the first piece of the body. */
export type Silence = 'headers' | 'chunks';

export class SilentServer {
  private readonly held: { readonly res: ServerResponse; readonly rest: string }[] = [];
  private arrived: (() => void)[] = [];
  /** The requests received, without the controls. */
  readonly seen: { readonly path: string; readonly body: string }[] = [];
  /** Requests whose connection was closed before the answer. */
  dropped = 0;

  private constructor(
    private readonly server: Server,
    readonly url: string,
  ) {}

  /** Answers every request with `parts`, and is silent before (`headers`) or after (`chunks`) the first one. */
  static async start(silence: Silence, parts: readonly [string, string], type = 'text/event-stream'): Promise<SilentServer> {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const silent = new SilentServer(server, `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
    server.on('request', (req, res) => void silent.take(req, res, { silence, parts, type }));
    return silent;
  }

  private async take(req: IncomingMessage, res: ServerResponse, answer: { silence: Silence; parts: readonly [string, string]; type: string }): Promise<void> {
    let body = '';
    for await (const chunk of req) {
      body += String(chunk);
    }
    res.on('error', () => undefined);
    const [first, second] = answer.parts;
    if (answer.silence === 'chunks') {
      res.writeHead(200, { 'content-type': answer.type });
      res.write(first);
    }
    if (req.url === '/control') {
      return; // never answered: the limit ends it
    }
    res.on('close', () => (this.dropped += res.writableFinished ? 0 : 1));
    this.seen.push({ path: req.url ?? '', body });
    this.held.push({ res, rest: answer.silence === 'chunks' ? second : first + second });
    this.arrived.splice(0).forEach((tell) => tell());
  }

  /** Resolves once a request waits for its answer. */
  async waiting(): Promise<void> {
    while (this.held.length === 0) {
      await new Promise<void>((resolve) => this.arrived.push(resolve));
    }
  }

  /** The code a plain `fetch`, sent now, fails with: whoever waits here has waited longer than the limit. */
  async limitPasses(): Promise<string> {
    await this.waiting();
    try {
      await (await fetch(`${this.url}/control`)).text();
      return 'no limit';
    } catch (error) {
      return String((error as { cause?: { code?: unknown } }).cause?.code);
    }
  }

  /** Sends what was held back. */
  answer(): void {
    for (const { res, rest } of this.held.splice(0)) {
      res.end(rest);
    }
  }

  async close(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((resolve) => this.server.close(resolve));
  }
}
