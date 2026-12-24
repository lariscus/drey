import { createHash } from 'node:crypto';

/**
 * req-871: an API key's fingerprint — the first 16 hex characters of SHA-256("drey-key:" + key).
 * A program that keeps accounts of its own (the Crew runner) uses the same rule, so the
 * Assistant's connection and such an account on one key meet on one budget: neither side changes it alone. Computed in memory where the key is
 * read; the key is never stored beside it.
 */
export function keyFingerprint(key: string): string {
  return createHash('sha256').update(`drey-key:${key}`).digest('hex').slice(0, 16);
}
