/**
 * The localhost HTTP face of the MCP server: a single `POST /mcp`
 * endpoint over the SDK's Streamable HTTP transport, **stateless** and
 * answering in plain JSON (a tools-only server never pushes to the
 * client, so there is no session and no SSE stream).
 *
 * Bound to 127.0.0.1 only. It is opt-in on top of `mcp.enabled`
 * (`McpConfig.httpEnabled`) precisely because it is a listening socket --
 * see `docs/09_architecture_decisions/0021-mcp-vault-server.md`.
 *
 * Binding to loopback does not keep a web page out: a browser on this
 * machine can reach it too. So every request must carry a local `Host`,
 * and an `Origin` -- which only a browser sends -- must be local as well.
 *
 * While the owner asks for a key, a request without one of them gets a
 * bare 401 before anything else about it is looked at (`access-key.ts`).
 * Each program has its own, which also tells who is calling (`caller.ts`).
 */
import * as http from 'node:http';
import type { Socket } from 'node:net';
import type { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { McpKey } from '../../shared/app-config';
import { isLocalHost, isLocalOrigin } from '../../shared/loopback-request';
import { keySent } from './access-key';
import { runAsCaller, type McpCaller } from './caller';
import { placeSaid } from './place-said';

/** Who may come in, read anew for every request. */
export interface McpAccess {
  /** Whether a program without a key is refused. */
  readonly askKey: boolean;
  readonly keys: readonly McpKey[];
}

const OPEN: McpAccess = { askKey: false, keys: [] };

export class McpHttpTransport {
  private server: http.Server | null = null;
  private port: number | null = null;
  /** The connections that were let in, each with the keys it sent; null stands for none. */
  private readonly letIn = new Map<Socket, Set<string | null>>();

  /** `createServer` builds one MCP server per request (stateless mode). `keyUsed` hears the name of every key sent. */
  constructor(
    private readonly createServer: () => Server,
    private readonly access: () => McpAccess = () => OPEN,
    private readonly keyUsed: (name: string) => void = () => undefined,
  ) {}

  /** True while the endpoint is listening. */
  get running(): boolean {
    return this.server !== null;
  }

  get activePort(): number | null {
    return this.port;
  }

  /**
   * Starts (or restarts on a new port) the endpoint. Rejects if the port is taken. Called again after every change of
   * the settings: it also ends the connections whose key no longer counts, and no others.
   */
  async start(port: number): Promise<void> {
    if (this.server && this.port === port) {
      this.endRefusedConnections();
      return;
    }
    await this.stop();
    await new Promise<void>((resolve, reject) => {
      const server = http.createServer((req, res) => void this.onRequest(req, res));
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => {
        server.removeListener('error', reject);
        this.server = server;
        this.port = port;
        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    this.port = null;
    if (!server) {
      return;
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  /** Whether a request that came with this key would be let in now. */
  private admits(key: string | null): boolean {
    const { askKey, keys } = this.access();
    return !askKey || (key !== null && keys.some((entry) => entry.key === key));
  }

  private endRefusedConnections(): void {
    for (const [socket, sent] of this.letIn) {
      if ([...sent].some((key) => !this.admits(key))) {
        socket.destroy();
      }
    }
  }

  /** Notes what the connection was let in with, to end it when that no longer counts. */
  private remember(socket: Socket, key: string | null): void {
    const sent = this.letIn.get(socket);
    if (sent !== undefined) {
      sent.add(key);
      return;
    }
    this.letIn.set(socket, new Set([key]));
    socket.once('close', () => this.letIn.delete(socket));
  }

  private async onRequest(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const { askKey, keys } = this.access();
    const sent = keySent(keys, req.headers.authorization);
    if (askKey && sent === null) {
      res.writeHead(401).end();
      return;
    }
    const key = sent?.key ?? null;
    this.remember(req.socket, key);
    if (sent !== null) {
      this.keyUsed(sent.name);
    }
    await this.answer(req, res, { program: sent?.name ?? null, place: placeSaid(req.headers), admitted: () => this.admits(key) });
  }

  private async answer(req: http.IncomingMessage, res: http.ServerResponse, caller: McpCaller): Promise<void> {
    if (!isLocalHost(req.headers.host, this.port) || !isLocalOrigin(req.headers.origin)) {
      res.writeHead(403, { 'Content-Type': 'text/plain' }).end('Forbidden.');
      return;
    }
    if ((req.url ?? '/').split('?')[0] !== '/mcp') {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found. POST JSON-RPC to /mcp.');
      return;
    }
    if (req.method !== 'POST') {
      // Stateless: no GET stream to open, no session to DELETE.
      res.writeHead(405, { Allow: 'POST', 'Content-Type': 'text/plain' }).end('Method not allowed.');
      return;
    }

    // A stateless transport serves exactly one request, so each gets its
    // own transport and server; both go when the response is done.
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    const server = this.createServer();
    res.on('close', () => {
      void transport.close().catch(() => undefined);
      void server.close().catch(() => undefined);
    });
    try {
      await server.connect(transport);
      await runAsCaller(caller, () => transport.handleRequest(req, res));
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' }).end(
          JSON.stringify({
            jsonrpc: '2.0',
            id: null,
            error: { code: -32603, message: err instanceof Error ? err.message : String(err) },
          }),
        );
      }
    }
  }
}
