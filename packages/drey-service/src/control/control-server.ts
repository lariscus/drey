/**
 * Drey Service's control port (req-164): loopback only, the engine's token
 * as the bearer on every request. It authenticates and dispatches; the
 * routes live in one group class each.
 */
import { timingSafeEqual } from 'node:crypto';
import { once } from 'node:events';
import * as http from 'node:http';
import { routeContext, type RouteContext, type RouteGroup } from './route-context';

export function tokenMatches(header: string, token: string): boolean {
  const expected = Buffer.from(`Bearer ${token}`);
  const given = Buffer.from(header);
  return token !== '' && given.length === expected.length && timingSafeEqual(given, expected);
}

export class ControlServer {
  private server: http.Server | null = null;

  constructor(
    private readonly token: () => string,
    private readonly groups: readonly RouteGroup[],
    private readonly onError: (message: string) => void,
  ) {}

  /** Binds a free loopback port; resolves with it. */
  async listen(): Promise<number> {
    const server = http.createServer((req, res) => void this.answer(req, res));
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    if (address === null || typeof address === 'string') {
      throw new Error('the service control port did not bind');
    }
    this.server = server;
    return address.port;
  }

  close(): void {
    this.server?.close();
  }

  /** Every request gets an answer, and none ends the process: this never rejects. */
  private async answer(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    try {
      const ctx = routeContext(req, res);
      if (!tokenMatches(req.headers.authorization ?? '', this.token())) {
        ctx.respond(401, { ok: false, error: 'unauthorized' });
        return;
      }
      await this.route(ctx);
    } catch (error) {
      this.failed(res, error);
    }
  }

  private async route(ctx: RouteContext): Promise<void> {
    for (const group of this.groups) {
      if (await group.handle(ctx)) {
        return;
      }
    }
    ctx.respond(404, { ok: false, error: 'not found' });
  }

  private failed(res: http.ServerResponse, error: unknown): void {
    try {
      this.onError(`control: ${error instanceof Error ? error.message : String(error)}`);
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.write(JSON.stringify({ ok: false, error: 'internal error' }));
      }
      res.end();
    } catch {
      res.destroy();
    }
  }
}
