/**
 * A model endpoint that answers from the fixtures (req-538): for each case it
 * replays the reference reply as an OpenAI-compatible stream (its tool calls
 * first, then the JSON envelope), and answers the voice judge with a verdict.
 * It drives the whole path a live run takes, with no network.
 */
import type { EvalCase } from './eval-case';
import type { ModelEndpoint } from './model-endpoint';

interface WireMessage {
  readonly role: string;
  readonly content: string | null;
}

export interface WireRequest {
  readonly url: string;
  readonly messages: readonly WireMessage[];
  readonly tools?: readonly unknown[];
}

const frame = (payload: unknown): string => `data: ${JSON.stringify(payload)}\n\n`;

function stream(frames: readonly string[]): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const text of [...frames, 'data: [DONE]\n\n']) {
        controller.enqueue(new TextEncoder().encode(text));
      }
      controller.close();
    },
  });
  return new Response(body, { status: 200 });
}

const textReply = (text: string): Response => stream([frame({ choices: [{ index: 0, delta: { content: text } }] }), frame({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })]);

function toolReply(evalCase: EvalCase): Response {
  const calls = evalCase.reference.toolCalls.map((call, index) => ({ index, id: `call_${index}`, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.args) } }));
  return stream([frame({ choices: [{ index: 0, delta: { tool_calls: calls } }] }), frame({ choices: [{ index: 0, delta: {}, finish_reason: 'tool_calls' }] })]);
}

/** The case whose owner line the request's last user message carries (the longest match wins). */
function caseOf(cases: readonly EvalCase[], messages: readonly WireMessage[]): EvalCase {
  const last = [...messages].reverse().find((message) => message.role === 'user')?.content ?? '';
  const hits = cases.filter((evalCase) => last.includes(evalCase.turn)).sort((a, b) => b.turn.length - a.turn.length);
  if (hits[0] === undefined) {
    throw new Error(`no case matches the request: ${last.slice(0, 80)}`);
  }
  return hits[0];
}

export function scriptedEndpoint(cases: readonly EvalCase[], verdict = { pass: true, reason: 'meets the criteria' }): { readonly endpoint: ModelEndpoint; readonly requests: WireRequest[] } {
  const requests: WireRequest[] = [];
  const transport = (url: unknown, init?: RequestInit): Promise<Response> => {
    const body = JSON.parse(String(init?.body)) as { messages: WireMessage[]; tools?: unknown[] };
    requests.push({ url: String(url), messages: body.messages, ...(body.tools === undefined ? {} : { tools: body.tools }) });
    if (body.messages[0]?.content?.includes('judge-prompt-version') === true) {
      return Promise.resolve(textReply(JSON.stringify(verdict)));
    }
    const evalCase = caseOf(cases, body.messages);
    if (evalCase.reference.toolCalls.length > 0 && !body.messages.some((message) => message.role === 'tool')) {
      return Promise.resolve(toolReply(evalCase));
    }
    const { say, thought, proposals } = evalCase.reference;
    return Promise.resolve(textReply(JSON.stringify({ say, thought: thought ?? '', commands: proposals })));
  };
  return { endpoint: { provider: 'openai-compat', baseUrl: 'http://127.0.0.1:1234/v1', model: 'scripted', fetch: transport as typeof fetch }, requests };
}
