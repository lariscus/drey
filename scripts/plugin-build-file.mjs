/**
 * What a plugin's build needs from outside its own folder: `plugins/<id>/build.json`, all paths from the
 * repo root. A plugin without the file needs nothing.
 *
 *   sources   folders its renderer may import at runtime besides its own and `shared/`
 *   watch     folders whose change rebuilds the plugins in the dev loop
 *   catalogs  English catalogs shipped in one file with its own `strings.en.json`
 *   copy      folders its main side reads at runtime, copied to the same place under the build output
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

const LISTS = ['sources', 'watch', 'catalogs', 'copy'];

/** The four lists of one plugin; throws on a list the build does not know. */
export function pluginBuildFile(pluginDir) {
  const file = path.join(pluginDir, 'build.json');
  const said = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const unknown = Object.keys(said).filter((key) => !LISTS.includes(key));
  if (unknown.length > 0) {
    throw new Error(`${file} names ${unknown.join(', ')}: a build file has ${LISTS.join(', ')}.`);
  }
  return Object.fromEntries(LISTS.map((key) => [key, said[key] ?? []]));
}

/** The `watch` folders of every plugin of the repository. */
export function watchedForPlugins(repoRoot) {
  const plugins = path.join(repoRoot, 'plugins');
  return readdirSync(plugins, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => pluginBuildFile(path.join(plugins, entry.name)).watch);
}
