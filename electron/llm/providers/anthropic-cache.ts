/**
 * Prompt-cache breakpoints of the Anthropic dialect (req-349). Anthropic caches
 * the request's prefix in the order tools → system → messages, up to each block
 * that carries `cache_control: {type: 'ephemeral'}` (at most four per request).
 * A call that asks for it (`LlmChatOptions.promptCache`, the Assistant's chats)
 * gets them where the prefix stops changing:
 *
 *  1. the last tool spec — the tool list is fixed for a call and, for a chat,
 *     for as long as its switches stay;
 *  2. the system message's one block — role, environment, tool rules; the
 *     engine keeps it free of anything that changes from turn to turn;
 *  3. the last message **before** the owner's turn — the history, identical to
 *     the previous turn's request up to its end;
 *  4. the newest message of a later round of the tool loop (a tool result) —
 *     the next round re-sends everything up to it.
 *
 * The owner's turn is the last plain `user` message of the transcript (a tool
 * result is a `tool` message, so inside the loop it is still the question).
 * A breakpoint below the model's minimum cacheable prefix is ignored by the API,
 * never refused.
 */
import {
  ownerTurnIndex,
  toAnthropicMessages,
  type AnthropicBlock,
  type AnthropicMessage,
  type AnthropicToolsWire,
  type ChatAttachment,
  type ChatMessage,
} from '../../../shared/llm';

const EPHEMERAL = { type: 'ephemeral' } as const;

export type MarkedBlock = AnthropicBlock & { cache_control?: typeof EPHEMERAL };
export type MarkedMessage = { role: AnthropicMessage['role']; content: MarkedBlock[] };
export type MarkedTool = AnthropicToolsWire & { cache_control?: typeof EPHEMERAL };
export type SystemBlock = { type: 'text'; text: string; cache_control?: typeof EPHEMERAL };

/** What the Anthropic body carries once the breakpoints are set. */
export interface CachedPayload {
  readonly system: readonly SystemBlock[] | null;
  readonly messages: readonly MarkedMessage[];
  readonly tools: readonly MarkedTool[] | undefined;
}

/** The images of a call and the turn they ride on. */
export interface TurnImages {
  readonly attachments?: readonly ChatAttachment[];
  readonly turn: number;
}

/** The block `canonical[0..end)` ends on, as a position in the adapted messages; null when it adapts to nothing. */
function blockEndingAt(
  canonical: readonly ChatMessage[],
  end: number,
  images: TurnImages,
): { readonly message: number; readonly block: number } | null {
  const prefix = toAnthropicMessages(canonical.slice(0, end), images.attachments, images.turn).messages;
  const last = prefix[prefix.length - 1];
  // Adapting only ever appends (a neighbour of the same role merges into the last
  // message), so the position found in the prefix is the same block in the whole request.
  return last === undefined ? null : { message: prefix.length - 1, block: last.content.length - 1 };
}

/** The request's `system`, `messages` and `tools` with the breakpoints. */
export function cachedPayload(
  canonical: readonly ChatMessage[],
  tools: readonly AnthropicToolsWire[] | undefined,
  images: TurnImages = { turn: ownerTurnIndex(canonical) },
): CachedPayload {
  const adapted = toAnthropicMessages(canonical, images.attachments, images.turn);
  const messages: MarkedMessage[] = adapted.messages.map((message) => ({
    role: message.role,
    content: message.content.map((block) => ({ ...block })),
  }));
  const turnStart = ownerTurnIndex(canonical);
  const cuts = [turnStart === -1 ? null : turnStart, canonical.length > turnStart + 1 ? canonical.length : null];
  for (const cut of cuts) {
    const at = cut === null ? null : blockEndingAt(canonical, cut, images);
    const target = at === null ? undefined : messages[at.message]?.content[at.block];
    if (target !== undefined) {
      target.cache_control = EPHEMERAL;
    }
  }
  const marked =
    tools === undefined
      ? undefined
      : tools.map((tool, index): MarkedTool =>
          index === tools.length - 1 ? { ...tool, cache_control: EPHEMERAL } : tool,
        );
  return {
    system:
      adapted.system === null
        ? null
        : [{ type: 'text', text: adapted.system, cache_control: EPHEMERAL }],
    messages,
    tools: marked,
  };
}
