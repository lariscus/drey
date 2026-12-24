/** The `package.json` of a built package: its entries, what it needs from npm, and its version. */
import { isBuiltin } from 'node:module';
import { builtPath } from './layout.mjs';

/** Two copies of these break silently: the editor compares its classes by identity. The consumer brings the one copy. */
const ONE_COPY = /^(?:@codemirror\/|@lezer\/|codemirror$|electron$)/;

export function packageNameOf(specifier) {
  return specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');
}

/**
 * `{ dependencies, peerDependencies }` for the npm packages named by code or types; a type-only one may need `@types`.
 * Drey's `package.json` gives the range; what comes only along with another package gets the one the lock file holds.
 */
export function thirdParty(codeNeeds, typeNeeds, root, lock) {
  const known = { ...root.devDependencies, ...root.dependencies };
  const wanted = new Set();
  for (const need of [...codeNeeds, ...typeNeeds]) if (!isBuiltin(need)) wanted.add(packageNameOf(need));
  for (const name of [...typeNeeds].map(packageNameOf)) if (`@types/${name}` in known) wanted.add(`@types/${name}`);
  const dependencies = {};
  const peerDependencies = {};
  for (const name of [...wanted].filter((n) => !n.startsWith('@drey/')).sort()) {
    const locked = lock.packages[`node_modules/${name}`]?.version;
    if (!(name in known) && !locked) throw new Error(`the packages need ${name}, which Drey does not install`);
    (ONE_COPY.test(name) ? peerDependencies : dependencies)[name] = known[name] ?? `^${locked}`;
  }
  return { dependencies, peerDependencies };
}

/** The `exports` of a package. A type-only entry has no code: a runtime import of it fails by name. */
export function exportsOf(entries, assets) {
  const lines = entries.map(({ subpath, file, runtime }) => [
    subpath === '' ? '.' : `./${subpath}`,
    { types: `./${builtPath(file, 'types')}`, ...(runtime ? { default: `./${builtPath(file, 'js')}` } : {}) },
  ]);
  const files = assets.map((name) => [`./${name}`, `./${name}`]);
  return Object.fromEntries([...lines, ...files].sort(([a], [b]) => (a < b ? -1 : 1)));
}

export function manifestOf({ pkg, version, root, exports, needs, siblings }) {
  const peers = { ...Object.fromEntries(siblings.map(({ name, version: v }) => [name, v])), ...needs.peerDependencies };
  return {
    name: pkg.name,
    version,
    description: pkg.about,
    license: root.license,
    author: root.author,
    repository: root.repository,
    type: 'module',
    sideEffects: ['**/*.css'],
    engines: root.engines,
    exports,
    dependencies: needs.dependencies,
    peerDependencies: Object.fromEntries(Object.entries(peers).sort(([a], [b]) => (a < b ? -1 : 1))),
    peerDependenciesMeta: 'electron' in peers ? { electron: { optional: true } } : undefined,
  };
}
