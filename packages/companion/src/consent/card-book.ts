/**
 * Where the consent gate keeps its cards (req-541). Until the host move (req-549) the engine's chat files
 * stay the cards' home for Pia's turns; this in-process book is what the core and its specs run on.
 */
import type { ConsentCard } from '../core/consent-gate';

export interface CardBook {
  /** The next unused card id, `c-<n>`. */
  mint(): Promise<string>;
  get(id: string): Promise<ConsentCard | null>;
  put(card: ConsentCard): Promise<void>;
  all(): Promise<readonly ConsentCard[]>;
}
