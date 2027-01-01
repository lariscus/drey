/**
 * The tools of one answer, for a program that runs its own tool loop (ADR-0211): an MCP server over Streamable HTTP on
 * the loopback address, with a port and a key of its own, made for this answer and gone with it.
 *
 * A call can wait for the owner's click for hours, and programs give up a silent one: Claude Code after 60 seconds for a
 * plain answer and after 5 minutes for a silent stream. So every answer is a stream that is open at once and says every
 * {@link KEEP_ALIVE_MS} that the call still runs. The other half is the program's own limit, which the plugin sets
 * (`ModelTools.callTimeoutMs`).
 *
 * A tool can come with the answer of a call, such as a guide's. Claude Code then asks for the list, but starts its next
 * step as soon as the answer is there, without the new tool (2.1.346: it has to have the list a few milliseconds before). So
 * the answer waits until the program has the list.
 *
 * A program that gives up closes the connection of the call, or sends `notifications/cancelled` and leaves it open. Then
 * the call's signal aborts: the question to the owner goes, and nothing he presses afterwards does anything.
 */
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, CancelledNotificationSchema, ListToolsRequestSchema, type CallToolResult, type RequestId, type ServerNotification } from '@modelcontextprotocol/sdk/types.js';
import { PICTURES_NOTE, answerPictures, answerText, type ToolAnswer, type ToolSpec } from '../../shared/llm';
import { isLocalHost, isLocalOrigin } from '../../shared/loopback-request';
import { keySent, newAccessKey } from '../mcp';

export const KEEP_ALIVE_MS = 20_000;
/** For a program that never asks for the list again: then the answer goes without it. */
const ASKS_AGAIN_MS = 2_000;
/** What a program gets to take the list in; 10 were enough on an idle computer. */
const TAKES_IN_MS = 250;

const PATH = '/mcp';

export interface AnswerToolsPort {
  /** Read anew for every list: a tool can come while the answer is written. */
  specs(): readonly ToolSpec[];
  /** One call. `signal` aborts when the program gives it up or the server closes. A reject leaves the call without an answer. */
  call(name: string, argsJson: string, signal: AbortSignal): Promise<ToolAnswer>;
}

/** One request that is open: what ends it. */
interface OpenRequest {
  readonly res: http.ServerResponse;
  readonly gone: AbortController;
  /** The calls it brought, by the ids the program gave them. */
  readonly calls: Set<RequestId>;
}

export class AnswerTools {
  readonly key = newAccessKey();
  private portNumber = 0;
  private readonly open = new Set<OpenRequest>();
  /** The calls that wait until the program has the new list. */
  private readonly untilListed = new Set<() => void>();
  private readonly server = http.createServer((req, res) => void this.take(req, res));

  private constructor(
    private readonly port: AnswerToolsPort,
    private readonly keepAliveMs: number,
    private readonly asksAgainMs: number,
  ) {
    // Node ends a request that takes longer than five minutes to arrive; the answers here have no limit.
    this.server.requestTimeout = 0;
  }

  static async start(port: AnswerToolsPort, keepAliveMs = KEEP_ALIVE_MS, asksAgainMs = ASKS_AGAIN_MS): Promise<AnswerTools> {
    const tools = new AnswerTools(port, keepAliveMs, asksAgainMs);
    await new Promise<void>((resolve, reject) => {
      tools.server.once('error', reject);
      tools.server.listen(0, '127.0.0.1', resolve);
    });
    tools.portNumber = (tools.server.address() as AddressInfo).port;
    return tools;
  }

  get url(): string {
    return `http://127.0.0.1:${this.portNumber}${PATH}`;
  }

  /** Every call that waits is over, and nothing answers at the address any more. */
  close(): void {
    this.open.forEach(({ gone }) => gone.abort());
    this.server.close();
    this.server.closeAllConnections();
  }

  private async take(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const refused = this.refusal(req);
    if (refused !== null) {
      res.writeHead(refused).end();
      return;
    }
    const request: OpenRequest = { res, gone: new AbortController(), calls: new Set() };
    this.open.add(request);
    const mcp = this.serverOf(request);
    // Stateless: a transport and a server for each request, as Drey's own MCP server has them.
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      this.open.delete(request);
      request.gone.abort();
      void transport.close().catch(() => undefined);
      void mcp.close().catch(() => undefined);
    });
    try {
      await mcp.connect(transport);
      await transport.handleRequest(req, res);
    } catch {
      res.destroy();
    }
  }

  /** The status that turns a request away, before anything else about it is looked at; null: it may come in. */
  private refusal(req: http.IncomingMessage): number | null {
    if (keySent([{ name: 'answer', key: this.key, lastUsed: null }], req.headers.authorization) === null) {
      return 401;
    }
    if (!isLocalHost(req.headers.host, this.portNumber) || !isLocalOrigin(req.headers.origin)) {
      return 403;
    }
    return req.url !== PATH ? 404 : req.method === 'POST' ? null : 405;
  }

  /** The program waits no longer for the call `id`; that comes as a request of its own, so the call is looked up among all that are open. */
  private givenUp(id: RequestId | undefined): void {
    for (const { res, gone, calls } of this.open) {
      if (id !== undefined && calls.has(id)) {
        gone.abort();
        res.destroy();
      }
    }
  }

  private serverOf({ res, gone, calls }: OpenRequest): Server {
    const mcp = new Server({ name: 'drey', version: '1' }, { capabilities: { tools: { listChanged: true } } });
    mcp.setRequestHandler(ListToolsRequestSchema, () => {
      const waiting = [...this.untilListed];
      res.once('close', () => setTimeout(() => waiting.forEach((go) => go()), TAKES_IN_MS));
      return { tools: this.port.specs().map(({ name, description, parameters }) => ({ name, description, inputSchema: { ...parameters } })) };
    });
    mcp.setNotificationHandler(CancelledNotificationSchema, ({ params }) => this.givenUp(params.requestId));
    mcp.setRequestHandler(CallToolRequestSchema, async ({ params }, { requestId, sendNotification }) => {
      calls.add(requestId);
      const quiet = this.keepAlive(res, params._meta?.progressToken, sendNotification);
      const before = this.port.specs().length;
      try {
        const answer = await this.port.call(params.name, JSON.stringify(params.arguments ?? {}), gone.signal);
        if (this.port.specs().length !== before) {
          const listed = this.nextList();
          await sendNotification({ method: 'notifications/tools/list_changed' });
          await listed;
        }
        return resultOf(answer);
      } catch (error) {
        // No answer: the program gave the call up, or the whole answer is over.
        res.destroy();
        throw error;
      } finally {
        quiet();
      }
    });
    return mcp;
  }

  private async nextList(): Promise<void> {
    let go: () => void = () => undefined;
    const listed = new Promise<void>((resolve) => (go = resolve));
    this.untilListed.add(go);
    const timer = setTimeout(go, this.asksAgainMs);
    await listed;
    clearTimeout(timer);
    this.untilListed.delete(go);
  }

  private keepAlive(res: http.ServerResponse, progressToken: string | number | undefined, send: (notification: ServerNotification) => Promise<void>): () => void {
    let progress = 0;
    const timer = setInterval(() => {
      if (progressToken !== undefined) {
        void send({ method: 'notifications/progress', params: { progressToken, progress: ++progress } }).catch(() => undefined);
      } else if (res.headersSent && !res.writableEnded) {
        res.write(': waiting\n\n');
      }
    }, this.keepAliveMs);
    return () => clearInterval(timer);
  }
}

function resultOf(answer: ToolAnswer): CallToolResult {
  const text = answerText(answer);
  const pictures = answerPictures(answer);
  return {
    content: [
      { type: 'text', text },
      ...pictures.map(({ mediaType, base64 }) => ({ type: 'image' as const, mimeType: mediaType, data: base64 })),
      ...(pictures.length === 0 ? [] : [{ type: 'text' as const, text: PICTURES_NOTE }]),
    ],
    ...(text.startsWith('Error:') ? { isError: true } : {}),
  };
}
