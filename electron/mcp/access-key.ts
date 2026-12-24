/**
 * The key a program must send to Drey's MCP server while the owner asks for one (`McpConfig.askKey`). The key itself
 * lives in the settings, sealed on disk like the other secrets (`config-secrets.ts`).
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const KEY_BYTES = 32;

export function newAccessKey(): string {
  return randomBytes(KEY_BYTES).toString('base64url');
}

const digest = (text: string): Buffer => createHash('sha256').update(text, 'utf8').digest();

/**
 * Whether a request with this `Authorization` header may enter. `required` null: no key is asked. An empty one lets
 * nobody in: the key was asked for and could not be read. Digests have one length, so the comparison takes the same
 * time for every key sent.
 */
export function admits(required: string | null, authorization: string | undefined): boolean {
  if (required === null) {
    return true;
  }
  const sent = /^Bearer +(\S+) *$/i.exec(authorization ?? '')?.[1] ?? '';
  return timingSafeEqual(digest(sent), digest(required)) && required !== '';
}
