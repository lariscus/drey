/** What main and the card of a call that waits say to each other (`main/ability-cards.ts`, `renderer/ability-card.ts`). */
import type { AbilityAsk, AbilityRefused } from '../../../shared/plugin-api';

export interface CardRef {
  readonly chat: string;
  /** The id of the call. */
  readonly id: string;
}

/** A click, with what the card in that window says. */
export interface PressRef extends CardRef {
  readonly seen: string;
}

/** All a card says, as one text: a window that still shows an older card sends another one than the chat's note gives. */
export const seenOf = (ask: AbilityAsk): string =>
  JSON.stringify(ask, (_, value: unknown) => (typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value));

/**
 * What came of a click. `settled`: the chat's note holds it. `changed`: nothing ran, and the note holds the card as it
 * is by now. `gone`: another click came first, or the card is not there.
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
