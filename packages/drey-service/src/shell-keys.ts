import { SERVICE_PREF_KEYS, servicePatchOf, type ServicePrefs } from '../../../shared/service-settings';
import { SERVICE_TOKEN_KEY } from './service-token';

/** The vault of the last start, for a start that names none (at log-in). */
export const SERVICE_VAULT_KEY = 'service.vaultPath';
/** The id of the part the home belongs to (`home-owner.ts`). */
export const HOME_OWNER_KEY = 'service.homeOwner';
export const SERVICE_IDLE_KEY = SERVICE_PREF_KEYS.idleMinutes;

const FIELD_OF: ReadonlyMap<string, string> = new Map(Object.entries(SERVICE_PREF_KEYS).map(([field, key]) => [key, field]));

/** The preference a key stands for; undefined for any other key. */
export const prefFieldOf = (key: string): string | undefined => FIELD_OF.get(key);

/** The settings only the shell writes: the owner's preferences for the service, its token, its last vault, whose home it is. */
export const isShellKey = (key: string): boolean => FIELD_OF.has(key) || key === SERVICE_TOKEN_KEY || key === SERVICE_VAULT_KEY || key === HOME_OWNER_KEY;

/**
 * A wished change of the preferences as the store takes it; what is unknown or not valid is dropped. Start with
 * Windows belongs to the background service: on also switches the service on.
 */
export function prefEntriesOf(raw: unknown): readonly (readonly [string, unknown])[] {
  const patch = servicePatchOf(raw);
  const whole = patch.autostart === true && patch.enabled === undefined ? { ...patch, enabled: true } : patch;
  return Object.entries(whole).map(([field, value]) => [SERVICE_PREF_KEYS[field as keyof ServicePrefs], value] as const);
}
