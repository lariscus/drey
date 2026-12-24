/**
 * req-1007 (review A3, follow-up 3): the connection's flag *May read private folders* belongs to the connection the
 * owner trusted. A write that changes the provider, the base URL or the key turns it off, unless that write sets the
 * flag itself (its value differs from the one before). Main's config store applies it to every write; the Settings
 * draft applies the same rule, so the screen shows what will land.
 */
import { sameAddress } from './key-address';
import { llmKeyOf } from './provider-keys';
import type { LlmConfig } from './schema';

/**
 * Whether the connection is another one: provider, address or its key changed. Another spelling of the address is no
 * change, and the key of another provider or address is no part of it.
 */
export const connectionMoved = (previous: LlmConfig, next: LlmConfig): boolean =>
  next.provider !== previous.provider || !sameAddress(next.baseUrl, previous.baseUrl) || llmKeyOf(next) !== llmKeyOf(previous);

/** `next` with the flag off when its connection moved away from `previous` and the flag was not set in the same write. */
export function withPrivateReset(previous: LlmConfig, next: LlmConfig): LlmConfig {
  const moved = connectionMoved(previous, next);
  const setHere = next.mayReadPrivate !== previous.mayReadPrivate;
  return moved && !setHere && next.mayReadPrivate ? { ...next, mayReadPrivate: false } : next;
}
