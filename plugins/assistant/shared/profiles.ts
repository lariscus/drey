import type { LlmCapabilities } from '../../../shared/llm';
import type { ChosenModel } from '../../../shared/plugin-api';

/** Asks what the model of a profile takes; its payload is a `TurnProfileRequest`. */
export const PROFILE_IPC = 'chat:profile';

/** `refused`: why no message can be sent with it. */
export type ProfileAnswer = { readonly capabilities: LlmCapabilities; readonly modelName?: string } | { readonly refused: string };

/** What a window or a file says of a chosen model; undefined: nothing that names one. */
export function chosenModelOf(raw: unknown): ChosenModel | undefined {
  const { id, provider, baseUrl } = (raw ?? {}) as Record<string, unknown>;
  if (typeof id !== 'string' || id === '') {
    return undefined;
  }
  return { id, ...(typeof provider === 'string' ? { provider } : {}), ...(typeof baseUrl === 'string' ? { baseUrl } : {}) };
}
