/**
 * The keys programs send to Drey's MCP server, one per program (`McpConfig.keys`). They live in the settings, sealed on
 * disk like the other secrets (`config-secrets.ts`).
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import type { McpKey } from '../../shared/app-config';

const KEY_BYTES = 32;

export function newAccessKey(): string {
  return randomBytes(KEY_BYTES).toString('base64url');
}

const digest = (text: string): Buffer => createHash('sha256').update(text, 'utf8').digest();

/**
 * The entry whose key this `Authorization` header carries, or null. Digests have one length and every entry is
 * compared, so the time says neither how much of a key was right nor which one matched. An entry without a key (it
 * could not be read) matches nothing.
 */
export function keySent(keys: readonly McpKey[], authorization: string | undefined): McpKey | null {
  const sent = digest(/^Bearer +(\S+) *$/i.exec(authorization ?? '')?.[1] ?? '');
  let found: McpKey | null = null;
  for (const entry of keys) {
    const same = timingSafeEqual(sent, digest(entry.key));
    found = same && entry.key !== '' ? entry : found;
  }
  return found;
}
