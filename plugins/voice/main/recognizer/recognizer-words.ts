/** What the main process and the recognizer's own process tell each other. */
import type { ListeningLanguage } from '../../shared/listening';

export type RecognizerCommand =
  /** First of all, once. */
  | { readonly type: 'load'; readonly folder: string }
  /** A run begins; one that is still open is finished first. */
  | { readonly type: 'begin'; readonly run: number; readonly language: ListeningLanguage }
  | { readonly type: 'hear'; readonly run: number; readonly samples: Float32Array }
  /** No more sound comes: the last words are asked for. */
  | { readonly type: 'finish'; readonly run: number };

export type RecognizerNotice =
  | { readonly type: 'loaded' }
  /** After every stretch of sound. `text`: every word of the run so far. `heard`: the seconds of its sound that are worked through. */
  | { readonly type: 'words'; readonly run: number; readonly text: string; readonly heard: number }
  | { readonly type: 'finished'; readonly run: number; readonly text: string };
