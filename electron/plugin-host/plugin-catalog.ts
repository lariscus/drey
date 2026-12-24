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
    return owned && !this.coreKeys.includes(key) ? null : i18n.t('plugins.refused.foreign_text', { name: plugin.name, key });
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
      return i18n.t('plugins.refused.core_area', { name: plugin.name, area });
    }
    const other = [...this.owners].find(([taken, owner]) => owner.id !== plugin.id && meet(taken, area));
    return other === undefined ? null : i18n.t('plugins.refused.taken_area', { name: plugin.name, area, other: other[1].name });
  }
}

/** The plugin's texts, or undefined when it has none. Rejects with a sentence for the user when they are refused. */
export async function readPluginCatalog(rootDir: string, plugin: TextOwner, areas: TextAreas): Promise<Catalog | undefined> {
  const file = path.join(rootDir, 'strings.en.json');
  const stat = await lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (stat === undefined) return undefined;
  if (!stat.isFile()) throw new Error('strings.en.json must be a regular file');
  const value = parsed(await readFile(file, 'utf8'));
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('strings.en.json must contain a message object');
  }
  refuse(areas.refusal(plugin));
  const messages: Record<string, string> = {};
  for (const [key, text] of Object.entries(value)) {
    refuse(areas.keyRefusal(plugin, key));
    const valid = MESSAGE_KEY_PATTERN.test(key.startsWith(plugin.id + '.') ? 'plugin' + key.slice(plugin.id.length) : key);
    if (!valid || typeof text !== 'string' || text.trim() === '' || text === key) {
      throw new Error('Invalid plugin message: ' + key);
    }
    // Parse before registration so a malformed package does not publish half a catalog.
    try {
      new IntlMessageFormat(text, 'en');
    } catch (error) {
      throw new Error(`Invalid plugin message: ${key} (${String(error)})`, { cause: error });
    }
    messages[key] = text;
  }
  return messages;
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`strings.en.json is not valid JSON: ${String(error)}`, { cause: error });
  }
}

function refuse(reason: string | null): void {
  if (reason !== null) throw new Error(reason);
}
