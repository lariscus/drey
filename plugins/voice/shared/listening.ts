/** What the two sides of the plugin tell each other about listening (`ctx.ipc` / `api.backend`). */
import type { SpokenLanguage } from './spoken-words';
import type { InstallFault } from './voice-setup';

/** The language the recognition expects; `auto`: it tells German from English by itself. */
export type ListeningLanguage = 'auto' | SpokenLanguage;
export const LISTENING_LANGUAGES: readonly ListeningLanguage[] = ['auto', 'de', 'en'];

export interface ListeningSetup {
  /** `unpacking`: everything is loaded and gets its place. */
  readonly state: 'none' | 'loading' | 'unpacking' | 'stopped' | 'installed';
  readonly fault: InstallFault | null;
  /** Bytes: here already, and to do in all; of the packed files, or of the unpacked ones while they get their place. */
  readonly have: number;
  readonly total: number;
  /** What it takes on the disk, bytes. */
  readonly takes: number;
  readonly language: ListeningLanguage;
  readonly pause: SendPause;
}

/** After how many seconds without a word a conversation by voice sends; 0: only when the user does. */
export const SEND_PAUSES = [1.5, 2, 3, 5, 0] as const;
export type SendPause = (typeof SEND_PAUSES)[number];

/** What the recognition is given: one channel, 16000 samples a second, from -1 to 1. */
export const HEARD_RATE = 16_000;
/** More than the window sends at once; what is longer is no sound of it. */
export const MAX_HEARD = HEARD_RATE * 2;

/** Why the recognition cannot start; each has its sentence in the catalog (`voice.listening.fault.<fault>`). */
export type ListenFault = 'none' | 'blocked' | 'exchanged' | 'missing';
/** The answer to `listen` with the number the window gave the run. */
export type ListenAnswer = { readonly kind: 'ok' } | { readonly kind: 'refused'; readonly fault: ListenFault };

/** `hear`: the next stretch of a run. */
export interface HeardSound {
  readonly run: number;
  readonly samples: Float32Array;
}

/** The event `heard`, for the window that listens. `words`: every word of the run so far, and the seconds of its sound that are worked through. */
export type HeardWord =
  | { readonly run: number; readonly kind: 'ready' }
  | { readonly run: number; readonly kind: 'words'; readonly text: string; readonly heard: number }
  /** The run is over with these words: it was finished here, or another window took over. */
  | { readonly run: number; readonly kind: 'finished'; readonly text: string }
  /** The recognition did not start, or ended by itself; the words told so far are all there are. */
  | { readonly run: number; readonly kind: 'failed'; readonly begun: boolean };
