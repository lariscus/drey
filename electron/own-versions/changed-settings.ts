import { promises as fsp } from 'node:fs';
import * as path from 'node:path';
import { isSealed, type SecretCipher } from '../config-secrets';
import { nameOfForeignSetting, nameOfSetting } from './setting-names';
import type { SettingsPlaces } from './settings-copy';
import { readObject } from './version-files';

/** Names only. No value leaves this module. */
export interface ChangedSettings {
  readonly settings: readonly string[];
  /** Keys and passwords. */
  readonly keys: readonly string[];
}

const SEALED = 'enc:v1:';
/** A key that lies there in the clear, because the system could not seal it. */
const KEY_NAME = /(api_?key|token|password|secret)s?($|\.)/i;

type Leaves = Map<string, { readonly value: string; readonly key: boolean }>;

export interface Comparison {
  /** The copy of the settings, a folder of `SettingsCopy`. */
  readonly copy: string;
  readonly places: SettingsPlaces;
  readonly cipher: Pick<SecretCipher, 'decrypt'>;
  readonly nameOfPlugin: (id: string) => string;
}

/** What the owner changed since a copy was taken, by name. Sealed keys are opened in memory, since a key is sealed anew at each save. */
export async function changedSince({ copy, places, cipher, nameOfPlugin }: Comparison): Promise<ChangedSettings> {
  const settings = new Set<string>();
  const keys = new Set<string>();
  const compare = async (before: string, now: string, nameOf: (place: string) => string | null): Promise<void> => {
    const [old, current] = [await leavesIn(before, cipher), await leavesIn(now, cipher)];
    for (const place of new Set([...old.keys(), ...current.keys()])) {
      const [was, is] = [old.get(place), current.get(place)];
      const name = was?.value === is?.value ? null : nameOf(place);
      if (name !== null) {
        (was?.key === true || is?.key === true ? keys : settings).add(name);
      }
    }
  };
  await compare(path.join(copy, 'drey', 'app-config.json'), path.join(places.userData, 'app-config.json'), nameOfSetting);
  await compare(path.join(copy, 'service', 'config.json'), path.join(places.serviceHome, 'config.json'), (place) => nameOfForeignSetting('Drey Service', place));
  for (const id of await pluginsWithSettings([path.join(copy, 'plugins'), path.join(places.userData, 'plugins')])) {
    await compare(path.join(copy, 'plugins', id, 'config.json'), path.join(places.userData, 'plugins', id, 'config.json'), (place) => nameOfForeignSetting(nameOfPlugin(id), place));
  }
  return { settings: [...settings].sort(), keys: [...keys].sort() };
}

async function pluginsWithSettings(folders: readonly string[]): Promise<ReadonlySet<string>> {
  const names = await Promise.all(folders.map((folder) => fsp.readdir(folder).catch(() => [])));
  return new Set(names.flat().filter((name) => /^[a-z][a-z0-9-]*$/.test(name)));
}

async function leavesIn(file: string, cipher: Comparison['cipher']): Promise<Leaves> {
  const leaves: Leaves = new Map();
  collect((await readObject(file)) ?? {}, '', { leaves, cipher });
  return leaves;
}

function collect(value: unknown, place: string, into: { readonly leaves: Leaves; readonly cipher: Comparison['cipher'] }): void {
  if (typeof value === 'object' && value !== null) {
    for (const [name, inner] of Object.entries(value)) {
      collect(inner, place === '' ? name : `${place}.${name}`, into);
    }
    return;
  }
  const sealed = typeof value === 'string' && isSealed(value);
  const key = sealed || (typeof value === 'string' && value !== '' && KEY_NAME.test(place));
  into.leaves.set(place, { value: JSON.stringify(sealed ? opened(value, into.cipher) : value), key });
}

/** One that cannot be opened is compared as it is. */
function opened(value: string, cipher: Comparison['cipher']): string {
  try {
    return cipher.decrypt(Buffer.from(value.slice(SEALED.length), 'base64'));
  } catch {
    return value;
  }
}
