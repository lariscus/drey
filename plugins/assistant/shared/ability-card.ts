/** What main and the card of a call that waits say to each other (`main/ability-cards.ts`, `renderer/ability-card.ts`). */
import type { AbilityRefused } from '../../../shared/plugin-api';

export interface CardRef {
  readonly chat: string;
  /** The id of the call. */
  readonly id: string;
}

/**
 * What came of a click. `settled`: the chat's note holds it. `changed`: nothing ran, and the note holds the card as it
 * would be now. `gone`: another click came first, or the card is not there.
 */
export type CardPressed = { readonly kind: 'settled' } | { readonly kind: 'changed' } | { readonly kind: 'gone' } | AbilityRefused;

/** A thing of an ability, by the ability's id and its own. */
export interface ThingRef {
  readonly ability: string;
  readonly id: string;
}

export const ABILITY_IPC = { look: 'ability:look', press: 'ability:press', stop: 'ability:stop', discard: 'ability:discard', thing: 'ability:thing', openThing: 'ability:openThing' } as const;

/** Pushed when a thing may have changed, or an ability came or went. */
export const THINGS_CHANGED = 'ability:changed';
