/**
 * The Electron side of the one tool loop (ADR-0071, req-539): the loop
 * itself lives in `shared/llm/tool-loop.ts` behind its provider port; this
 * adapter hands it a provider's {@link RequestRound} and makes an empty
 * reply the provider taxonomy's `bad-reply` {@link LlmError}. Both HTTP
 * providers call the loop through here; a caller's `beforeRound` runs
 * before every round is sent.
 */
import {
  type ChatMessage,
  type LlmChatResult,
  type RequestRound,
  type ToolLoopOptions,
  runToolLoop as runSharedToolLoop,
} from '../../shared/llm';
import type { LlmChatOptions } from './llm-client';
import { LlmError } from './llm-errors';

export type { ModelReply, RequestRound, ToolMode } from '../../shared/llm';
export { DEFAULT_TOOL_ROUNDS, TOOL_RESULT_MAX_CHARS, toChatToolCall } from '../../shared/llm';

export function runToolLoop(
  messages: readonly ChatMessage[],
  options: ToolLoopOptions & Pick<LlmChatOptions, 'beforeRound'>,
  request: RequestRound,
): Promise<LlmChatResult> {
  const beforeRound = options.beforeRound;
  return runSharedToolLoop(messages, options, {
    // M3 (ADR-0141): the caller's check runs before each round goes out; a throw rejects the call.
    request:
      beforeRound === undefined
        ? request
        : async (...round) => {
            beforeRound();
            return request(...round);
          },
    emptyReply: (message) => new LlmError('bad-reply', message),
  });
}
