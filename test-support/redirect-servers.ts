import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface Arrived {
  readonly method: string;
  readonly path: string;
  readonly headers: IncomingMessage['headers'];
  readonly body: string;
}

/** Two servers on this machine: `front` answers with a redirect to where `to` says, `back` records what reaches it. */
export class RedirectServers {
  readonly arrived: Arrived[] = [];
  readonly asked: Arrived[] = [];
  /** The status and the target of the redirect; null: `front` answers `reply` itself. */
  redirect: (request: Arrived) => { readonly status: number; readonly to: string } | null = () => ({ status: 307, to: this.back });
  reply = '{"data":[]}';
  front = '';
  back = '';
  private readonly servers: Server[] = [];

  static async start(): Promise<RedirectServers> {
    const pair = new RedirectServers();
    pair.back = await pair.listen((request) => {
      pair.arrived.push(request);
      return null;
    });
    pair.front = await pair.listen((request) => {
      pair.asked.push(request);
      return pair.redirect(request);
    });
    return pair;
  }

  private async listen(answer: (request: Arrived) => { readonly status: number; readonly to: string } | null): Promise<string> {
    const server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => (body += chunk.toString('utf8')));
      req.on('end', () => {
        const moved = answer({ method: req.method ?? '', path: req.url ?? '', headers: req.headers, body });
        if (moved === null) {
          res.writeHead(200, { 'content-type': 'application/json' }).end(this.reply);
        } else {
          res.writeHead(moved.status, { location: moved.to }).end();
        }
      });
    });
    this.servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  async close(): Promise<void> {
    for (const server of this.servers) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  }
}
