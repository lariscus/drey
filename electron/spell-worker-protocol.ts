import type { DictionarySpec } from './spell-engine';

/** Main -> worker. `id` pairs the answer with the call. */
export type SpellRequest =
  | { readonly id: number; readonly op: 'state'; readonly spec: DictionarySpec; readonly keep: boolean }
  | { readonly id: number; readonly op: 'check'; readonly spec: DictionarySpec; readonly words: readonly string[] }
  | { readonly id: number; readonly op: 'suggest'; readonly spec: DictionarySpec; readonly word: string }
  | { readonly id: number; readonly op: 'drop' };

/** Worker -> main. */
export type SpellResponse =
  | { readonly id: number; readonly ok: true; readonly result: unknown }
  | { readonly id: number; readonly ok: false; readonly error: string };

/** A request before it has an id. */
export type SpellCall =
  | { readonly op: 'state'; readonly spec: DictionarySpec; readonly keep: boolean }
  | { readonly op: 'check'; readonly spec: DictionarySpec; readonly words: readonly string[] }
  | { readonly op: 'suggest'; readonly spec: DictionarySpec; readonly word: string }
  | { readonly op: 'drop' };
