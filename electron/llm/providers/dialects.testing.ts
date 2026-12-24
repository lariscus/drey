/** Both HTTP dialects behind one shape, for the specs that hold for either. Spec-only: nothing in the app imports this. */
import type { ConnectionSource, LlmClient } from '../llm-client';
import { LlmDebugLog } from '../llm-debug-log';
import { AnthropicMessagesProvider } from './anthropic-messages';
import { OpenAiCompatProvider } from './openai-compat';

export interface Dialect {
  readonly name: string;
  readonly make: (config: ConnectionSource, debug: LlmDebugLog) => LlmClient;
  /** One streamed piece of text, as an SSE frame. */
  readonly text: (words: string) => string;
  /** The frames that end an answer; `reason` in the dialect's own words. */
  readonly end: (reason?: 'done' | 'length') => string;
  /** An error the endpoint sends in the middle of a stream. */
  readonly error: (message: string) => string;
  /** A streamed answer that calls the tool `name` without arguments, its end included. */
  readonly call: (name: string) => string;
  /** The body of an answer that is not streamed. */
  readonly body: (words: string) => unknown;
}

const data = (payload: unknown): string => `data: ${JSON.stringify(payload)}\n\n`;

export const DIALECTS: readonly Dialect[] = [
  {
    name: 'openai-compat',
    make: (config, debug) => new OpenAiCompatProvider('openai-compat', config, debug),
    text: (words) => data({ choices: [{ delta: { content: words } }] }),
    end: (reason = 'done') => `${data({ choices: [{ delta: {}, finish_reason: reason === 'length' ? 'length' : 'stop' }] })}data: [DONE]\n\n`,
    error: (message) => data({ error: { message, code: 502 } }),
    call: (name) =>
      `${data({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'c1', function: { name, arguments: '{}' } }] } }] })}${data({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}data: [DONE]\n\n`,
    body: (words) => ({ choices: [{ message: { content: words }, finish_reason: 'stop' }] }),
  },
  {
    name: 'anthropic',
    make: (config, debug) => new AnthropicMessagesProvider('anthropic', config, debug),
    text: (words) => data({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: words } }),
    end: (reason = 'done') => data({ type: 'message_delta', delta: { stop_reason: reason === 'length' ? 'max_tokens' : 'end_turn' } }) + data({ type: 'message_stop' }),
    error: (message) => `event: error\n${data({ type: 'error', error: { type: 'overloaded_error', message } })}`,
    call: (name) =>
      data({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'c1', name } }) + data({ type: 'message_delta', delta: { stop_reason: 'tool_use' } }) + data({ type: 'message_stop' }),
    body: (words) => ({ content: [{ type: 'text', text: words }], stop_reason: 'end_turn' }),
  },
];

/** A provider of `dialect` on `baseUrl`, with its debug log. */
export function clientOf(dialect: Dialect, baseUrl = 'http://trusted.test'): { readonly client: LlmClient; readonly debug: LlmDebugLog } {
  const llm = { enabled: true, baseUrl, apiKey: 'key-1', model: 'some-model' };
  const debug = new LlmDebugLog();
  return { client: dialect.make({ get: () => ({ llm }) } as unknown as ConnectionSource, debug), debug };
}
