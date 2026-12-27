/** What the two sides of the plugin tell each other (`ctx.ipc` / `api.backend`). */

import type { SpokenLanguage } from './spoken-words';

/** Why nothing can be spoken now; each has its sentence in the catalog (`voice.fault.<fault>`). */
export type VoiceFault =
  | 'no_voice'
  | 'program_blocked'
  | 'program_changed'
  | 'program_missing'
  | 'no_program'
  | 'program_gone'
  | 'program_wrong'
  | 'no_model'
  | 'model_gone'
  | 'model_no_description'
  | 'model_incomplete'
  | 'model_remote'
  | 'model_no_voice'
  | 'both_ended'
  | 'both_unsaid';

export interface SpeakRequest {
  readonly id: number;
  readonly text: string;
  /** The language of the answer: it decides which voice reads it. */
  readonly language: SpokenLanguage;
}

/** How a sentence ended; `failed`: the program could not say it, `words` in its own words, for the user. */
export type SpeakResult = { readonly kind: 'said' | 'stopped' } | { readonly kind: 'failed'; readonly words: string };

/** The event `sound`: the next stretch of a sentence, 16 bit mono samples, little endian. */
export interface SoundChunk {
  readonly id: number;
  readonly samples: Uint8Array;
}

export const SAMPLE_RATE = 24_000;
/** How many times faster than the model speaks. */
export const SPEEDS: readonly number[] = [1, 1.15, 1.3, 1.45];
export const NORMAL_SPEED = 1.15;
/** The silence that stays around the words of a sentence, ms: it is part of the pause that is heard. */
export const KEPT_SILENCE_MS = 60;
/** More than any sentence; what is longer is no sentence. */
export const MAX_SPOKEN = 4_000;
