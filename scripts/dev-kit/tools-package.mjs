/** The two parts of a kit that are programs: `@drey/plugin-tools`, and `use-drey.mjs`, which needs nothing installed. */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { iconNames } from './icon-names.mjs';

const NEEDS = ['esbuild', 'eslint', 'intl-messageformat', 'typescript', 'typescript-eslint'];
const AT_BUILD = new Set(['esbuild', 'intl-messageformat', 'typescript']);

const bundle = (repoRoot, entry, outfile) =>
  build({ absWorkingDir: repoRoot, entryPoints: [`scripts/dev-kit/${entry}`], outfile, bundle: true, platform: 'node', format: 'esm', target: 'node22', packages: 'external', logLevel: 'warning' });

export const writeUseDrey = (repoRoot, kit) => bundle(repoRoot, 'use-drey/use-drey.mjs', path.join(kit, 'use-drey.mjs'));

/** What `plugin-build.mjs` judges a plugin against: this Drey's version, its icon names and the plugins it brings, with their text areas. */
export function hostOf(repoRoot, { version }) {
  const manifests = readdirSync(path.join(repoRoot, 'plugins')).filter((id) => id !== 'sample').map((id) => path.join(repoRoot, 'plugins', id, 'plugin.json')).filter(existsSync);
  return { drey: version, icons: iconNames(repoRoot), plugins: manifests.map((file) => JSON.parse(readFileSync(file, 'utf8'))).map(({ id, name, textAreas }) => ({ id, name, textAreas })) };
}

/** Writes the package into `folder` and returns its manifest. */
export async function writeToolsPackage(repoRoot, folder, root) {
  mkdirSync(folder, { recursive: true });
  for (const file of ['build-plugin.mjs', 'eslint.mjs', 'package-plugin.mjs', 'try.mjs']) await bundle(repoRoot, `plugin-tools/${file}`, path.join(folder, file));
  for (const file of ['tsconfig.main.json', 'tsconfig.renderer.json']) cpSync(path.join(repoRoot, 'scripts/dev-kit/plugin-tools', file), path.join(folder, file));
  writeFileSync(path.join(folder, 'drey.json'), `${JSON.stringify(hostOf(repoRoot, root), null, 1)}\n`);
  const known = { ...root.dependencies, ...root.devDependencies };
  const manifest = {
    name: '@drey/plugin-tools',
    version: root.version,
    description: 'What a Drey plugin in its own repository is built, type checked and linted with.',
    license: root.license,
    author: root.author,
    repository: root.repository,
    type: 'module',
    engines: root.engines,
    exports: { './build-plugin': './build-plugin.mjs', './eslint': './eslint.mjs', './package-plugin': './package-plugin.mjs', './try': './try.mjs', './tsconfig.main.json': './tsconfig.main.json', './tsconfig.renderer.json': './tsconfig.renderer.json' },
    peerDependencies: Object.fromEntries(NEEDS.map((name) => [name, rangeOf(known, name)])),
    peerDependenciesMeta: Object.fromEntries(NEEDS.filter((name) => !AT_BUILD.has(name)).map((name) => [name, { optional: true }])),
  };
  writeFileSync(path.join(folder, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

function rangeOf(known, name) {
  if (!(name in known)) throw new Error(`Drey's package.json no longer names ${name}, which @drey/plugin-tools needs`);
  return known[name];
}
