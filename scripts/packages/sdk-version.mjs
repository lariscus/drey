/** The version of the plugin SDK, `<major>.<minor>`: `PLUGIN_API_VERSION` in its source. */
import { readFileSync } from 'node:fs';
import path from 'node:path';

export function sdkVersion(repoRoot) {
  const found = /PLUGIN_API_VERSION = \{ major: (\d+), minor: (\d+) \}/.exec(readFileSync(path.join(repoRoot, 'shared/plugin-api/versions.ts'), 'utf8'));
  if (!found) throw new Error('shared/plugin-api/versions.ts does not name PLUGIN_API_VERSION');
  return `${found[1]}.${found[2]}`;
}
