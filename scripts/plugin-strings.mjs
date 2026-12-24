/**
 * The English catalog a built plugin ships (ADR-0091; req-936). Usually the plugin's own
 * `strings.en.json` as it is. A plugin whose `build.json` names more `catalogs` (a package of its own keeps
 * them, so its other programs read the same file without importing a plugin) ships them all as one
 * `strings.en.json`. A key in two fails the build: one key has one home.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pluginBuildFile } from './plugin-build-file.mjs';

/** The plugin's own messages merged with `extras` ([name, messages] pairs); throws on a key in two. */
export function mergeCatalogs(own, extras) {
  const merged = { ...own };
  const homeOf = new Map(Object.keys(own).map((key) => [key, 'strings.en.json']));
  for (const [name, messages] of extras) {
    for (const [key, text] of Object.entries(messages)) {
      if (homeOf.has(key)) {
        throw new Error(`Message key ${key} is in both ${homeOf.get(key)} and ${name}: one key has one home.`);
      }
      homeOf.set(key, name);
      merged[key] = text;
    }
  }
  return merged;
}

/**
 * The text of the `strings.en.json` the built plugin ships, or undefined when it has none. A plugin
 * without extra catalogs gets its file byte for byte.
 */
export function pluginStringsText(repoRoot, pluginDir) {
  const ownFile = path.join(pluginDir, 'strings.en.json');
  const extraFiles = pluginBuildFile(pluginDir).catalogs;
  const ownText = existsSync(ownFile) ? readFileSync(ownFile, 'utf8') : undefined;
  if (extraFiles.length === 0) return ownText;
  const own = ownText === undefined ? {} : JSON.parse(ownText);
  const extras = extraFiles.map((file) => [file, JSON.parse(readFileSync(path.join(repoRoot, file), 'utf8'))]);
  return JSON.stringify(mergeCatalogs(own, extras), null, 2) + '\n';
}
