import type { EffortLevel } from '../../../shared/llm';

/** What a turn is, as far as its effort level goes. */
export interface EffortOccasion {
  readonly review: boolean;
  /** The open note is a concept. */
  readonly concept: boolean;
  /** What the profile says: *Low* and *High* are the owner's word, *Medium* leaves it to the occasion. */
  readonly ofProfile?: EffortLevel | undefined;
}

/** The level of a turn for which the owner picked none: finding faults and shaping a concept need the thinking, a chat and a change of a text do not. */
export function defaultEffort(turn: EffortOccasion): EffortLevel {
  return turn.ofProfile !== undefined && turn.ofProfile !== 'medium' ? turn.ofProfile : turn.review || turn.concept ? 'high' : 'medium';
}
