import * as fs from 'node:fs';
import * as path from 'node:path';
import type { PluginManifest } from '../../shared/plugin-api';

/** What lies in the folder of the installed plugins under this id, whether or not it runs already; null when nothing does. */
export function installedManifest(userRoot: string, id: string): Pick<PluginManifest, 'name' | 'version' | 'defaultEnabled'> | null {
  if (path.basename(id) !== id) {
    return null;
  }
  try {
    const { name, version, defaultEnabled } = JSON.parse(fs.readFileSync(path.join(userRoot, id, 'plugin.json'), 'utf8')) as Partial<PluginManifest>;
    return typeof name === 'string' && typeof version === 'string' ? { name, version, ...(defaultEnabled === false ? { defaultEnabled } : {}) } : null;
  } catch {
    return null;
  }
}
