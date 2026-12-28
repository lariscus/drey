/** SDK 1.278 (ADR-0204): the profiles of Pia as a plugin sees them. The owner sets them in Settings. */
import type { EffortLevel } from '../llm';

/** The profile a turn runs with. */
export interface TurnProfileRequest {
  /** Its id; absent: the default one. */
  readonly profile?: string;
  /** The model chosen for the chat; absent: the profile's. */
  readonly model?: ChosenModel;
}

/** A model with where it was chosen: at another provider or address the same name is another model. */
export interface ChosenModel {
  /** As `LlmModelListing` names it. */
  readonly id: string;
  /** Both absent for a model of a plugin. */
  readonly provider?: string;
  readonly baseUrl?: string;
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
