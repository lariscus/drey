// Regenerates src/assets/licenses.json: the license manifest the "About"
// settings pane shows. Runs as the `prebuild` hook so a shipped build can
// never carry a stale list.
//
// Scope: production dependencies only (`dependencies` in package.json, which
// holds both the Electron-main and the renderer packages -- there is one
// root manifest, not a per-process split). devDependencies are the
// toolchain and are not distributed, so they are left out.
//
// This is a superset of Angular's own `dist/drey/3rdpartylicenses.txt`
// (which the production build extracts, but only for the JS bundled into
// the renderer). The manifest here also covers main-process packages
// (yaml, nspell, chokidar, ...) and is structured (name / version /
// license / text) so the pane can render it as a list.
//
// What a build carries without being such a dependency is listed in
// vendored-licenses.mjs.

import { createRequire } from 'node:module';
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { manifestOf } from './vendored-licenses.mjs';

// license-checker-rseidelsohn is a CommonJS module with no ESM default
// export -- pull it in through `require` from this .mjs script.
const require = createRequire(import.meta.url);
const checker = require('license-checker-rseidelsohn');

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outFile = resolve(repoRoot, 'src/assets/licenses.json');

// A worktree links node_modules to another checkout, a tree of the cut links every package in it. The checker then finds
// the direct dependencies only (40 of 324), so the committed list keeps its npm packages, and only the entries and texts
// of vendored-licenses.mjs are brought up to date; the checkout that holds the packages writes the whole list.
const isLink = (folder) => lstatSync(resolve(repoRoot, folder), { throwIfNoEntry: false })?.isSymbolicLink() === true;
const [aDependency] = Object.keys(JSON.parse(readFileSync(resolve(repoRoot, 'package.json'), 'utf8')).dependencies);
if (isLink('node_modules') || isLink(`node_modules/${aDependency}`)) {
  const packages = write(JSON.parse(readFileSync(outFile, 'utf8')).packages);
  console.log(`[licenses:generate] node_modules is lent by another checkout: the ${packages} entries keep their npm packages, the vendored ones are up to date`);
  process.exit(0);
}

/** No timestamp on purpose: the file must be byte-stable when the dependency tree is unchanged, so `prebuild` produces no git noise. */
function write(packages) {
  const manifest = manifestOf(repoRoot, packages);
  writeFileSync(outFile, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  return manifest.count;
}

/** One package of the checker's answer, as the list holds it. */
function entryOf([id, info]) {
  // id is "name@version"; the name itself may be scoped ("@scope/x"),
  // so split on the last "@".
  const at = id.lastIndexOf('@');
  const name = id.slice(0, at);
  const version = id.slice(at + 1);

  let licenseText = '';
  if (info.licenseFile) {
    try {
      licenseText = readFileSync(info.licenseFile, 'utf8');
    } catch {
      // A missing license file is not fatal -- the name still tells
      // the reader which license applies.
    }
  }

  return {
    name,
    version,
    license: Array.isArray(info.licenses)
      ? info.licenses.join(' OR ')
      : (info.licenses ?? 'UNKNOWN'),
    repository: info.repository ?? null,
    publisher: info.publisher ?? null,
    licenseText,
  };
}

checker.init(
  {
    start: repoRoot,
    production: true,
    // Our own package is `private` -- keep it out of the third-party list.
    excludePrivatePackages: true,
  },
  (err, packages) => {
    if (err) {
      console.error('[licenses:generate] license-checker failed:', err);
      process.exit(1);
    }

    const count = write(Object.entries(packages).map(entryOf));
    console.log(`[licenses:generate] wrote ${count} packages to ${outFile}`);
  },
);
