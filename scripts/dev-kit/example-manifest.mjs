/**
 * The example's `package.json` as the kit carries it: every package a plugin's project installs from npm, at the version
 * the kit was made with. `use-drey.mjs` names what is missing from this one list.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * `example` names the tools its own scripts and specs call; what the kit's `packages` cannot work without is added. A
 * peer that a package marks as optional is wanted only when the example names it.
 */
export function exampleManifest(example, packages, versionOf) {
  const names = new Set(Object.keys(example.devDependencies));
  for (const { dependencies = {}, peerDependencies = {}, peerDependenciesMeta = {} } of packages) {
    for (const name of Object.keys({ ...dependencies, ...peerDependencies })) if (!name.startsWith('@drey/') && !peerDependenciesMeta[name]?.optional) names.add(name);
  }
  return { ...example, devDependencies: Object.fromEntries([...names].sort().map((name) => [name, versionOf(name)])) };
}

/** The version installed in the checkout the kit is built from. */
export const installedIn = (repoRoot) => (name) => JSON.parse(readFileSync(path.join(repoRoot, 'node_modules', name, 'package.json'), 'utf8')).version;
