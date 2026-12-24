import type { LlmEndpoint } from '../../shared/app-config';
import { ownerTurnIndex, type ChatMessage } from '../../shared/llm';
import type { LlmChatOptions } from './llm-client';

/** The model of one call: the one it names, else the one in Settings; null when neither says one. The read point and every provider ask here. */
export function modelOfCall(named: string | null | undefined, configured: string | null | undefined): string | null {
  return named?.trim() || configured || null;
}

/** A call with where it goes, read from Settings once, when it starts: every request of it uses this and never Settings again. */
export interface PinnedCall extends LlmChatOptions {
  readonly model: string | undefined;
  readonly endpoint: LlmEndpoint;
  /** The owner's turn, which the images ride on: a tool loop only appends, so the index holds in every round. */
  readonly imageTurn: number;
}

export function pinnedCall(messages: readonly ChatMessage[], options: LlmChatOptions, llm: LlmEndpoint & { readonly model?: string | null }): PinnedCall {
  const endpoint = { baseUrl: llm.baseUrl.replace(/\/+$/, ''), apiKey: llm.apiKey };
  return { ...options, model: modelOfCall(options.model, llm.model) ?? undefined, endpoint, imageTurn: ownerTurnIndex(messages) };
}
