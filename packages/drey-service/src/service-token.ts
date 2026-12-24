import { randomBytes } from 'node:crypto';
import type { ServicePartSettings } from '../../../shared/plugin-api/service-part';

/** The key keeps the name it had before the service had parts: paired programs and an older build read it. */
export const SERVICE_TOKEN_KEY = 'engine.token';

/** The local bearer token of the service: the stored one, or a fresh one stored now. */
export async function serviceTokenOf(settings: Pick<ServicePartSettings, 'get' | 'set'>): Promise<string> {
  const stored = await settings.get<string>(SERVICE_TOKEN_KEY);
  if (stored !== undefined) {
    return stored;
  }
  const fresh = randomBytes(24).toString('hex');
  await settings.set(SERVICE_TOKEN_KEY, fresh);
  return fresh;
}
