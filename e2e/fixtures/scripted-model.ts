/**
 * A scripted OpenAI-compatible model for the e2e (req-657): one local server that answers every
 * model call the app makes — the Assistant's tool rounds, Pia's turns, chat titles, the classifier —
 * from a scenario script instead of a model. The specs that grew their own stub (`assistant-tools`,
 * `fidelity-concept-pia`, …) can move onto it one by one; the full-flow suite (`e2e/flow/`) starts here.
 *
 * A scenario is a list of rules, tried in order; the first whose `when` matches the request answers
 * it (`times` caps how often a rule may answer). A request no rule matches gets `fallback` (a plain
 * `OK.`), so a call the scenario did not foresee never hangs the app. Every request is recorded
 * (`requests`), so a spec asserts on what the app sent: the tools offered, the system prompt, the
 * tool results that came back.
 *
 * It speaks both shapes the providers use: a plain JSON completion and the SSE stream
 * (`stream: true`, `shared/llm/stream-assembly`), the content or the whole `tool_calls` in one delta.
 */
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';

/** One message of a chat completion request as the app sends it. */
export interface WireMessage {
  readonly role: string;
  readonly content: unknown;
  readonly tool_calls?: readonly { readonly function?: { readonly name?: string; readonly arguments?: string } }[];
}

/** A chat completion request as received. */
export interface ModelRequest {
  readonly model: string;
  readonly messages: readonly WireMessage[];
  /** The names of the tools offered on this call (empty when none). */
  readonly tools: readonly string[];
  readonly stream: boolean;
}

/** A tool call the scripted model makes. */
export interface ScriptedToolCall {
  readonly name: string;
  readonly args: Record<string, unknown>;
}

/** What the scripted model answers: text, tool calls, or both. */
export interface ScriptedReply {
  readonly content?: string;
  readonly toolCalls?: readonly ScriptedToolCall[];
  /** The endpoint fails with this message (HTTP 500) instead. */
  readonly fails?: string;
}

/** When a rule answers. Every given field must match. */
export interface ScriptedWhen {
  /** A tool of this name is offered on the call. */
  readonly offers?: string;
  /** No tools are offered (a chat title, the classifier, a plain completion). */
  readonly noTools?: boolean;
  /** The system prompt matches. */
  readonly system?: RegExp;
  /** The last user message matches. */
  readonly user?: RegExp;
  /** The last message is a tool result, and it matches (`/./` for any result). */
  readonly toolResult?: RegExp;
  /** The last message is the result of this tool. */
  readonly afterTool?: string;
  /** Anything else, on the whole request. */
  readonly test?: (request: ModelRequest) => boolean;
}

export interface ScriptedRule {
  /** A name for the spec's assertions (`answered`). */
  readonly name: string;
  readonly when: ScriptedWhen;
  readonly reply: ScriptedReply | ((request: ModelRequest) => ScriptedReply);
  /** How often the rule may answer; default unlimited. */
  readonly times?: number;
}

const textOf = (content: unknown): string => {
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part === 'object' && part !== null && typeof (part as { text?: unknown }).text === 'string' ? (part as { text: string }).text : '')).join('\n');
  }
  return '';
};

/** The text of the last message of a role. */
export function lastOf(request: ModelRequest, role: string): string {
  const found = [...request.messages].reverse().find((m) => m.role === role);
  return found === undefined ? '' : textOf(found.content);
}

/** The system prompt (every system message joined). */
export function systemOf(request: ModelRequest): string {
  return request.messages.filter((m) => m.role === 'system').map((m) => textOf(m.content)).join('\n');
}

/** The name of the tool whose result is the last message, or null. */
function lastToolName(request: ModelRequest): string | null {
  const messages = request.messages;
  const last = messages.at(-1);
  if (last?.role !== 'tool') {
    return null;
  }
  for (let i = messages.length - 2; i >= 0; i--) {
    const calls = messages[i]?.tool_calls;
    if (calls !== undefined && calls.length > 0) {
      return calls.at(-1)?.function?.name ?? null;
    }
  }
  return null;
}

function matches(when: ScriptedWhen, request: ModelRequest): boolean {
  const last = request.messages.at(-1);
  if (when.offers !== undefined && !request.tools.includes(when.offers)) return false;
  if (when.noTools === true && request.tools.length > 0) return false;
  if (when.system !== undefined && !when.system.test(systemOf(request))) return false;
  if (when.user !== undefined && !when.user.test(lastOf(request, 'user'))) return false;
  if (when.toolResult !== undefined && (last?.role !== 'tool' || !when.toolResult.test(textOf(last.content)))) return false;
  if (when.afterTool !== undefined && lastToolName(request) !== when.afterTool) return false;
  if (when.test !== undefined && !when.test(request)) return false;
  return true;
}

let callSeq = 0;

function wireMessage(reply: ScriptedReply): Record<string, unknown> {
  const message: Record<string, unknown> = { role: 'assistant', content: reply.content ?? '' };
  if (reply.toolCalls !== undefined && reply.toolCalls.length > 0) {
    message['tool_calls'] = reply.toolCalls.map((call) => ({ id: `call-${++callSeq}`, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.args) } }));
  }
  return message;
}

function send(res: http.ServerResponse, reply: ScriptedReply, stream: boolean): void {
  const message = wireMessage(reply);
  const finish = Array.isArray(message['tool_calls']) ? 'tool_calls' : 'stop';
  const usage = { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 };
  if (!stream) {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id: `cmpl-${callSeq}`, object: 'chat.completion', choices: [{ index: 0, message, finish_reason: finish }], usage }));
    return;
  }
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  const frame = (chunk: Record<string, unknown>): void => {
    res.write(`data: ${JSON.stringify(chunk)}\n\n`);
  };
  const delta: Record<string, unknown> = { role: 'assistant' };
  if (typeof message['content'] === 'string' && message['content'] !== '') {
    delta['content'] = message['content'];
  }
  if (Array.isArray(message['tool_calls'])) {
    delta['tool_calls'] = (message['tool_calls'] as Record<string, unknown>[]).map((call, index) => ({ index, ...call }));
  }
  frame({ choices: [{ index: 0, delta }] });
  frame({ choices: [{ index: 0, delta: {}, finish_reason: finish }], usage });
  res.write('data: [DONE]\n\n');
  res.end();
}

export class ScriptedModel {
  /** Every chat completion request, in order. */
  readonly requests: ModelRequest[] = [];
  /** The rule that answered each request (`fallback` when none did), parallel to `requests`. */
  readonly answered: string[] = [];
  private readonly used = new Map<string, number>();
  private server: http.Server | null = null;
  private port = 0;

  constructor(
    private rules: ScriptedRule[],
    private readonly fallback: ScriptedReply = { content: 'OK.' },
    /** The model id `/v1/models` lists. */
    readonly modelId = 'scripted-model',
  ) {}

  /** The OpenAI-compatible base URL (`…/v1`) to put in the app's LLM settings. */
  get baseUrl(): string {
    return `http://127.0.0.1:${this.port}/v1`;
  }

  /** Replaces the scenario (a spec's next phase); the requests so far are kept. */
  script(rules: ScriptedRule[]): void {
    this.rules = rules;
    this.used.clear();
  }

  /** Starts on a fixed port (the app's config is written before launch) or, with 0, any free one. */
  async start(port = 0): Promise<void> {
    this.server = http.createServer((req, res) => this.handle(req, res));
    await new Promise<void>((resolve) => this.server!.listen(port, '127.0.0.1', resolve));
    this.port = (this.server.address() as AddressInfo).port;
  }

  async stop(): Promise<void> {
    const server = this.server;
    this.server = null;
    if (server !== null) {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  }

  /** The requests a rule answered. */
  answersOf(name: string): ModelRequest[] {
    return this.requests.filter((_, i) => this.answered[i] === name);
  }

  private pick(request: ModelRequest): { name: string; reply: ScriptedReply } {
    for (const rule of this.rules) {
      const taken = this.used.get(rule.name) ?? 0;
      if ((rule.times === undefined || taken < rule.times) && matches(rule.when, request)) {
        this.used.set(rule.name, taken + 1);
        return { name: rule.name, reply: typeof rule.reply === 'function' ? rule.reply(request) : rule.reply };
      }
    }
    return { name: 'fallback', reply: this.fallback };
  }

  private handle(req: http.IncomingMessage, res: http.ServerResponse): void {
    const url = req.url ?? '';
    if (req.method === 'GET' && url.endsWith('/models')) {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ object: 'list', data: [{ id: this.modelId, object: 'model' }] }));
      return;
    }
    if (req.method !== 'POST' || !url.endsWith('/chat/completions')) {
      res.writeHead(404);
      res.end();
      return;
    }
    let raw = '';
    req.on('data', (chunk: Buffer) => (raw += chunk.toString()));
    req.on('end', () => {
      let body: { model?: string; messages?: WireMessage[]; tools?: { function?: { name?: string } }[]; stream?: boolean };
      try {
        body = JSON.parse(raw) as typeof body;
      } catch {
        res.writeHead(400);
        res.end();
        return;
      }
      const request: ModelRequest = {
        model: body.model ?? '',
        messages: body.messages ?? [],
        tools: (body.tools ?? []).map((t) => t.function?.name ?? '').filter((n) => n !== ''),
        stream: body.stream === true,
      };
      const { name, reply } = this.pick(request);
      this.requests.push(request);
      this.answered.push(name);
      if (reply.fails !== undefined) {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: reply.fails } }));
        return;
      }
      send(res, reply, request.stream);
    });
  }
}
