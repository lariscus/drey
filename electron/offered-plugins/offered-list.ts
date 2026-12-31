/** Reads `plugins.json`, the list of the publisher's own plugins (`specs/plugin-list.md`). */
import { validateManifest, type PluginManifest } from '../../shared/plugin-api';
import { MAX_ARCHIVE_BYTES } from '../plugin-host';

export const LIST_FORMAT = 1;

/** A plugin of the list. */
export interface OfferedEntry {
  readonly id: string;
  readonly description: string;
  /** What the list says of the plugin's manifest: its name, its version and what it needs. */
  readonly manifest: PluginManifest;
  /** Where the package lies in the repository. */
  readonly file: string;
  readonly size: number;
  readonly sha256: string;
}

/** One file straight in `packages/`: the name reaches Git as part of `HEAD:<file>`. */
const FILE = /^packages\/[A-Za-z0-9][A-Za-z0-9._-]*\.zip$/;
const SHA256 = /^[0-9a-f]{64}$/;

/** The plugins the list names, or null when it is no list this Drey can read. An entry that is wrong is left out, the others stay. */
export function readOfferedList(list: unknown): readonly OfferedEntry[] | null {
  const { format, plugins } = (list !== null && typeof list === 'object' ? list : {}) as Record<string, unknown>;
  if (format !== LIST_FORMAT || !Array.isArray(plugins)) {
    return null;
  }
  const entries = new Map<string, OfferedEntry>();
  for (const raw of plugins) {
    const entry = readEntry(raw);
    if (entry !== null && !entries.has(entry.id)) {
      entries.set(entry.id, entry);
    }
  }
  return [...entries.values()];
}

function readEntry(raw: unknown): OfferedEntry | null {
  const { id, name, version, requires, description, file, size, sha256 } = (raw !== null && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const read = validateManifest({ id, name, version, requires });
  if ('errors' in read || typeof description !== 'string') {
    return null;
  }
  if (typeof file !== 'string' || !FILE.test(file) || typeof sha256 !== 'string' || !SHA256.test(sha256)) {
    return null;
  }
  if (typeof size !== 'number' || !Number.isInteger(size) || size < 1 || size > MAX_ARCHIVE_BYTES) {
    return null;
  }
  return { id: read.manifest.id, description, manifest: read.manifest, file, size, sha256 };
}
