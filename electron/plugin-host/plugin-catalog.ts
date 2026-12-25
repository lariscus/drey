/**
 * The texts of a plugin package (`strings.en.json`, ADR-0091): read and checked before the plugin starts.
 * A plugin owns the keys under its id and under the areas its manifest declares (`textAreas`). A key outside
 * them, and an area that holds a key of the core or meets an area of a plugin with the older right (`TextAreas`),
 * is refused with a sentence for the user.
 */
import { lstat, readFile } from 'node:fs/promises';
import path from 'node:path';
import { IntlMessageFormat } from 'intl-messageformat';
import { MESSAGE_KEY_PATTERN, catalogKeys, i18n, type Catalog } from '../../shared/i18n';
import type { PluginManifest } from '../../shared/plugin-api';
import { RESERVED_TEXT_AREAS } from './reserved-text-areas';

export type TextOwner = Pick<PluginManifest, 'id' | 'name' | 'textAreas'>;

/** Whether `area` holds `key`: the key itself, or a key under it. */
const holds = (area: string, key: string): boolean => key === area || key.startsWith(area + '.');

/** The areas a plugin's id gives it: `note-tools` and `note_tools`. */
const idAreas = (id: string): readonly string[] => [id, id.replaceAll('-', '_')];

/** A key every plugin of this id may bring. */
const exampleOf = ({ id }: TextOwner): string => `${id}.title`;

const meet = (one: string, other: string): boolean => holds(one, other) || holds(other, one);

/**
 * Who owns which text area. The groups come in the order of their right: what is reserved, then what Drey ships,
 * then what is installed. A plugin that meets an area taken before it is refused and takes nothing. Within one
 * group the ids go first, then the declared areas in the order of the list.
 */
export class TextAreas {
  private readonly owners = new Map<string, TextOwner>();
  private readonly refused = new Map<string, string>();
  private readonly coreKeys: readonly string[];

  constructor(groups: readonly (readonly TextOwner[])[], coreKeys: readonly string[] = catalogKeys()) {
    this.coreKeys = coreKeys;
    for (const group of [[RESERVED_TEXT_AREAS], ...groups]) {
      for (const plugin of group) this.claim(plugin, idAreas(plugin.id), false);
      for (const plugin of group) this.claim(plugin, plugin.textAreas ?? [], plugin !== RESERVED_TEXT_AREAS);
    }
  }

  /** Why the plugin may not have its areas, as a sentence for the user, or null. */
  refusal(plugin: TextOwner): string | null {
    return this.refused.get(plugin.id) ?? null;
  }

  /** Why the plugin may not bring `key`, or null. */
  keyRefusal(plugin: TextOwner, key: string): string | null {
    const owned = [...idAreas(plugin.id), ...(plugin.textAreas ?? [])].some((area) => holds(area, key));
    return owned && !this.coreKeys.includes(key) ? null : i18n.t('plugins.refused.foreign_text', { name: plugin.name, key, example: exampleOf(plugin) });
  }

  private claim(plugin: TextOwner, areas: readonly string[], declared: boolean): void {
    if (this.refused.has(plugin.id)) return;
    for (const area of areas) {
      const reason = this.clash(plugin, area, declared);
      if (reason !== null) {
        this.refused.set(plugin.id, reason);
        return;
      }
    }
    for (const area of areas) this.owners.set(area, plugin);
  }

  private clash(plugin: TextOwner, area: string, declared: boolean): string | null {
    if (declared && this.coreKeys.some((key) => holds(area, key))) {
      return i18n.t('plugins.refused.core_area', { name: plugin.name, area, example: exampleOf(plugin) });
    }
    const other = [...this.owners].find(([taken, owner]) => owner.id !== plugin.id && meet(taken, area));
    return other === undefined ? null : i18n.t('plugins.refused.taken_area', { name: plugin.name, area, other: other[1].name, example: exampleOf(plugin) });
  }
}

/** The plugin's texts, or undefined when it has none. Rejects with a sentence for the user when they are refused. */
export async function readPluginCatalog(rootDir: string, plugin: TextOwner, areas: TextAreas): Promise<Catalog | undefined> {
  const { messages, problems } = await checkPluginCatalog(rootDir, plugin, areas);
  if (problems[0] !== undefined) throw new Error(problems[0]);
  return messages;
}

/** The plugin's texts with every reason to refuse them. The host stops at the first, a build names them all. */
export async function checkPluginCatalog(rootDir: string, plugin: TextOwner, areas: TextAreas): Promise<{ readonly messages?: Catalog; readonly problems: readonly string[] }> {
  const file = path.join(rootDir, 'strings.en.json');
  const stat = await lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (stat === undefined) return { problems: [] };
  if (!stat.isFile()) return { problems: ['strings.en.json must be a regular file'] };
  let value: unknown;
  try {
    value = JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    return { problems: [`strings.en.json is not valid JSON: ${String(error)}`] };
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { problems: [`strings.en.json must contain a message object, such as { "${plugin.id}.title": "${plugin.name}" }`] };
  }
  const refusal = areas.refusal(plugin);
  if (refusal !== null) return { problems: [refusal] };
  const entries = Object.entries(value);
  const problems = entries.flatMap(([key, text]) => areas.keyRefusal(plugin, key) ?? messageRefusal(plugin, key, text) ?? []);
  return { problems, ...(problems.length === 0 ? { messages: Object.fromEntries(entries) as Catalog } : {}) };
}

/** Why one entry is no message, as a sentence with the rule and an allowed example, or null. */
function messageRefusal(plugin: TextOwner, key: string, text: unknown): string | null {
  const { id, name } = plugin;
  if (!MESSAGE_KEY_PATTERN.test(key.startsWith(id + '.') ? 'plugin' + key.slice(id.length) : key)) {
    return i18n.t('plugins.refused.text_key', { name, key, example: allowedKey(plugin, key) });
  }
  if (typeof text !== 'string' || text.trim() === '' || text === key) {
    return i18n.t('plugins.refused.text_value', { name, key, example: `"${key}": "Put off"` });
  }
  try {
    // Parsed before the registration, so that a malformed package does not publish half a catalog.
    new IntlMessageFormat(text, 'en');
    return null;
  } catch (error) {
    return i18n.t('plugins.refused.text_icu', { name, key, reason: String(error), example: '{count}' });
  }
}

/** The key nearest to `key` that is allowed: `revisit.put_off` for `revisit.putOff`. */
function allowedKey(plugin: TextOwner, key: string): string {
  const own = idAreas(plugin.id).find((area) => holds(area, key));
  const parts = (own === undefined ? key : key.slice(own.length + 1)).split('.');
  const words = parts.map((part) =>
    part
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^[_0-9]+|_+$/g, ''),
  );
  const named = [...(own === undefined ? [] : [own]), ...words.filter((word) => word !== '')];
  return (named.length > 1 ? named : [...named, 'title']).join('.');
}
