import type { AppConfig } from './schema';
import { keepStoredProfiles } from './stored-profiles';

type Fields = Readonly<Record<string, unknown>>;

/** Maps whose keys the owner makes (a model id, a provider's key, a language, a command): a key that is gone was removed. */
const OWNER_KEYED = new Set(['llm.contextWindows', 'llm.pluginModel', 'llm.apiKeys', 'tools.webSearch.apiKeys', 'tools.abilities', 'profiles.all', 'profiles.all.*.model', 'profiles.all.*.rights.uses', 'spellcheck.languageWords', 'keybindings.overrides', 'tools.servers.transport.env', 'tools.servers.transport.headers']);

/** Settings this Drey removed: known, and dropped with the next save. `tools.vault.enabled` still means something when read. */
const RETIRED = new Set(['entry', 'templates.snippets', 'editor.trackChanges', 'editor.fontScale', 'tools.vault.enabled', 'tools.templates']);

/** What makes a server or a transport another one, so nothing said about the old one is carried over. */
const IDENTITY = ['id', 'key', 'kind', 'url', 'command'];

const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * The settings as they go to disk: `next`, plus every key of `stored` this Drey does not know. A newer Drey wrote
 * those, and going back one version for a while must not lose them. The running app never sees them. An unknown
 * *value* of a known key is not kept: the app replaced it by one it can use, and the owner may have changed it. Only a
 * profile keeps it until he changes that profile.
 */
export function keepUnknownSettings(stored: Fields, next: AppConfig): Fields {
  const merged = merge(stored, next as unknown as Fields, '');
  return { ...merged, profiles: keepStoredProfiles(stored['profiles'], next.profiles, merged['profiles']) };
}

/** The keys of a stored object this Drey does not know, to be written back beside its own. */
export function unknownKeysOf(stored: Fields, known: ReadonlySet<string>): Fields {
  return Object.fromEntries(Object.entries(stored).filter(([key]) => !known.has(key) && key !== '__proto__'));
}

function merge(stored: Fields, next: Fields, place: string): Fields {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(next)) {
    out[key] = mergeValue(stored[key], value, place + key);
  }
  if (OWNER_KEYED.has(place.slice(0, -1).replace(/^profiles\.all\.[^.]+\./, 'profiles.all.*.'))) {
    return out;
  }
  for (const [key, value] of Object.entries(stored)) {
    if (!Object.hasOwn(next, key) && key !== '__proto__' && !RETIRED.has(place + key)) {
      out[key] = value;
    }
  }
  return out;
}

function mergeValue(stored: unknown, next: unknown, place: string): unknown {
  if (Array.isArray(stored) && Array.isArray(next)) {
    return next.map((item: unknown) => {
      const same = stored.find((old: unknown) => isFields(old) && isFields(item) && sameThing(old, item));
      return mergeValue(same, item, place);
    });
  }
  return isFields(stored) && isFields(next) && sameThing(stored, next) ? merge(stored, next, `${place}.`) : next;
}

/** An entry of a list is the same by its id or key; a server also by its address, so a moved one starts anew. */
function sameThing(a: Fields, b: Fields): boolean {
  return IDENTITY.every((key) => a[key] === b[key]) && (!isFields(a['transport']) || !isFields(b['transport']) || sameThing(a['transport'], b['transport']));
}
