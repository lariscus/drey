/** A program as a plugin would start it, for the specs: it calls the tools of an answer over HTTP and can give up a call. */
import type { ModelEvent, ModelRequest, ModelSource, ModelTools, SourceModel } from '../../shared/plugin-api';

export const MODEL: SourceModel = { id: 'm', name: 'M 1', tools: true, pictures: true, pdfs: true, efforts: ['low', 'high'] };

export interface Heard {
  /** The words of the answer. */
  readonly text: string;
  readonly messages: readonly Record<string, unknown>[];
  /** Everything that came over the wire, keep-alives included. */
  readonly raw: string;
}

/** One request; `signal` closes its connection, as a program does that gives up. */
export async function post(tools: Pick<ModelTools, 'url' | 'key'>, method: string, params: object, more: { readonly signal?: AbortSignal; readonly headers?: Record<string, string>; readonly opened?: () => void } = {}): Promise<Heard> {
  const response = await fetch(tools.url, {
    method: 'POST',
    headers: { authorization: `Bearer ${tools.key}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...more.headers },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    ...(more.signal === undefined ? {} : { signal: more.signal }),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  more.opened?.();
  const raw = await response.text();
  const messages = raw.split('\n').flatMap((line) => (line.startsWith('data: ') ? [JSON.parse(line.slice(6)) as Record<string, unknown>] : []));
  const result = messages.find(({ id }) => id === 1)?.['result'] as { content?: { text?: string }[] } | undefined;
  return { raw, messages, text: (result?.content ?? []).map(({ text }) => text ?? '').join('\n') };
}

export const call = async (tools: ModelTools | null, name: string, args: object = {}, signal?: AbortSignal): Promise<string> =>
  (await post(tools!, 'tools/call', { name, arguments: args }, signal === undefined ? {} : { signal })).text;

/** What an MCP client does at its own time limit: it says so in a request of its own, and leaves the stream of the call open. */
export const cancel = (tools: Pick<ModelTools, 'url' | 'key'>, requestId = 1): Promise<Response> =>
  fetch(tools.url, {
    method: 'POST',
    headers: { authorization: `Bearer ${tools.key}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId, reason: 'Request timed out' } }),
  });

export const says = (text: string): ModelEvent[] => [{ kind: 'text', text }, { kind: 'end' }];

/** A source with one model, and the requests it got. */
export function sourceOf(answer: (request: ModelRequest) => AsyncIterable<ModelEvent>, more: Partial<ModelSource> = {}): ModelSource & { readonly got: ModelRequest[] } {
  const got: ModelRequest[] = [];
  return { id: 'demo', name: 'Demo', leavesComputer: true, models: () => [MODEL], got, answer: (request) => (got.push(request), answer(request)), ...more };
}
