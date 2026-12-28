/** `electron/abilities`: what plugins add to Pia (ADR-0204). Import from here. */
export { Abilities, type AbilitiesPorts } from './abilities';
export type { ChatCalls, WorldQuestion } from './ability-chat-calls';
export { isIdOf } from './ability-registry';
export { createAbilities } from './create-abilities';
