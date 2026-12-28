import type { LlmCapabilities } from '../../../shared/llm';

/** Asks what the model of a profile takes; its payload is a `TurnProfileRequest`. */
export const PROFILE_IPC = 'chat:profile';

/** `refused`: why no message can be sent with it. */
export type ProfileAnswer = { readonly capabilities: LlmCapabilities; readonly modelName?: string } | { readonly refused: string };
