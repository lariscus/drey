/** SDK 1.278 (ADR-0204): the profiles of Pia as a plugin sees them. The owner sets them in Settings. */
import type { EffortLevel } from '../llm';

/** The profile a turn runs with. */
export interface TurnProfileRequest {
  /** Its id; absent: the default one. */
  readonly profile?: string;
  /** The model chosen for the chat, as `LlmModelListing` names it; absent: the profile's. */
  readonly model?: string;
}

/** The profile in force. */
export interface ProfileInForce {
  readonly id: string;
  readonly name: string;
  readonly effort: EffortLevel;
  /** What the owner tells whoever answers with it; empty: nothing. */
  readonly instructions: string;
  /** Whether it may reach the internet at all. */
  readonly web: boolean;
}

export interface ProfileSettings {
  readonly id: string;
  readonly name: string;
  /** As `llm.model` is; null: the one of *AI model*. */
  readonly model: string | null;
  /** What the owner reads for it; absent: `model` is all there is. */
  readonly modelName?: string;
  readonly effort: EffortLevel;
  /** Whether the Web button is there. */
  readonly web: boolean;
}
