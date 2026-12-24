/** Builds the folders of the four packages. `build-packages.mjs` packs them; the specs and the check read the result. */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { assertSources, compile, crossSpecifiers } from './compile.mjs';
import { designTokens } from './design-tokens.mjs';
import { closure, outsideNeeds, planEntries } from './entry-plan.mjs';
import { PACKAGES, builtPath, internalSpecifierOf, ownerOf, productOwnerOf, specifierOf } from './layout.mjs';
import { exportsOf, manifestOf, thirdParty } from './manifests.mjs';
import { ModuleNames } from './module-names.mjs';
import { ALWAYS, ASSETS, LEAVING, TESTING } from './reviewed.mjs';
import { takenImports } from './taken.mjs';

/** Works out what the packages hold, without writing anything. */
export function planPackages(repoRoot, sites = takenImports(repoRoot)) {
  const names = new ModuleNames(repoRoot);
  const assets = new Map(Object.entries(ASSETS).flatMap(([pkg, files]) => Object.entries(files).map(([as, file]) => [file, `${pkg}/${as}`])));
  const testing = Object.values(TESTING).flat();
  const roots = new Set([...testing, ...ALWAYS]);
  for (const { to, names: taken } of sites) {
    if (productOwnerOf(to) === null || !to.endsWith('.ts')) continue;
    roots.add(to);
    const barrel = names.barrelFor(to, taken);
    if (barrel !== null) roots.add(barrel);
  }
  assertSources(repoRoot, [...roots, ...assets.keys()]);
  const units = compile(repoRoot, [...roots].sort());
  const plan = planEntries(sites, units, names, assets);
  const opened = [...plan.entries];
  const code = closure(units, [...opened.filter(([, e]) => e.runtime).map(([file]) => file), ...testing], 'jsNeeds');
  const types = closure(units, [...opened.map(([file]) => file), ...testing, ...code], 'typeNeeds');
  const homeless = [...code, ...types].filter((file) => ownerOf(file) === null);
  if (homeless.length > 0) throw new Error(`the packages would carry files of the application: ${homeless.join(', ')}`);
  return { ...plan, units, code, types, links: linksOf(units, code, types, plan.entries) };
}

/** Files one package needs from another although no consumer imports them: repo path -> whether at run time. */
function linksOf(units, code, types, entries) {
  const links = new Map();
  for (const [files, kind] of [[types, 'typeNeeds'], [code, 'jsNeeds']]) {
    for (const file of files) {
      for (const need of units.get(file)[kind]) {
        if (!units.has(need) || ownerOf(need) === ownerOf(file)) continue;
        const runtime = kind === 'jsNeeds';
        if (!entries.has(need) || (runtime && !entries.get(need).runtime)) links.set(need, runtime);
      }
    }
  }
  return links;
}

/** Writes the four package folders below `outDir` and the list of entries. Returns the plan and the manifests. */
export function writePackages(repoRoot, outDir, plan = planPackages(repoRoot)) {
  rmSync(outDir, { recursive: true, force: true });
  const [root, lock] = ['package.json', 'package-lock.json'].map((file) => JSON.parse(readText(repoRoot, file)));
  const versions = { ...Object.fromEntries(PACKAGES.map((p) => [p.name, root.version])), '@drey/plugin-sdk': sdkVersion(repoRoot) };
  const nameOf = (file) => (plan.entries.has(file) && !plan.links.has(file) ? specifierOf(file) : internalSpecifierOf(file));
  const manifests = PACKAGES.map((pkg) => {
    const folder = path.join(outDir, pkg.dir);
    writeModules(folder, pkg, plan, nameOf);
    const files = writeAssets(repoRoot, folder, pkg);
    const manifest = manifestOf({ pkg, version: versions[pkg.name], root, exports: exportsOf(entriesOf(pkg, plan), files), needs: thirdParty(...needsOf(pkg, plan), root, lock), siblings: siblingsOf(pkg, plan, versions) });
    put(folder, 'package.json', JSON.stringify(manifest, null, 2) + '\n');
    return manifest;
  });
  put(outDir, 'entries.json', JSON.stringify(entryList(plan), null, 2) + '\n');
  return { plan, manifests };
}

function writeModules(folder, pkg, plan, nameOf) {
  for (const [files, kind] of [[plan.code, 'js'], [plan.types, 'types']]) {
    for (const file of files) {
      if (ownerOf(file) !== pkg.name) continue;
      const unit = plan.units.get(file);
      const built = builtPath(file, kind);
      const map = kind === 'js' ? unit.map : null;
      const text = crossSpecifiers(unit[kind], nameOf).replace(/\n\/\/# sourceMappingURL=.*\s*$/, '\n');
      put(folder, built, map ? `${text}//# sourceMappingURL=${path.basename(built)}.map\n` : text);
      if (map) put(folder, `${built}.map`, map);
    }
  }
  const fakes = TESTING[pkg.name];
  if (fakes) for (const kind of ['js', 'types']) put(folder, builtPath('testing.ts', kind), fakes.map((file) => `export * from './${builtPath(file, 'js').slice('dist/'.length)}';\n`).join(''));
}

function writeAssets(repoRoot, folder, pkg) {
  const files = Object.entries(ASSETS[pkg.name] ?? {}).map(([as, file]) => [as, readText(repoRoot, file)]);
  if (pkg.name === '@drey/ui') files.push(['tokens.css', designTokens(readText(repoRoot, 'src/styles.css'))]);
  for (const [as, text] of files) put(folder, as, text);
  put(folder, 'LICENSE', readText(repoRoot, 'LICENSE'));
  return files.map(([as]) => as);
}

/** The lines of a package's `exports`: what consumers import, the fakes, and what the other packages need of it. */
function entriesOf(pkg, plan) {
  const own = [...plan.entries].filter(([file]) => ownerOf(file) === pkg.name).map(([file, { specifier, runtime }]) => ({ subpath: inside(specifier), file, runtime }));
  const links = [...plan.links].filter(([file]) => ownerOf(file) === pkg.name).map(([file, runtime]) => ({ subpath: inside(internalSpecifierOf(file)), file, runtime }));
  return [...own, ...links, ...(TESTING[pkg.name] ? [{ subpath: 'testing', file: 'testing.ts', runtime: true }] : [])];
}

const inside = (specifier) => specifier.split('/').slice(2).join('/');

const ownedBy = (pkg, files) => [...files].filter((file) => ownerOf(file) === pkg.name);

function needsOf(pkg, { units, code, types }) {
  return [outsideNeeds(units, ownedBy(pkg, code), 'jsNeeds'), outsideNeeds(units, ownedBy(pkg, types), 'typeNeeds')];
}

/** The other packages this one names, in code or in types, each at exactly the version of this build. */
function siblingsOf(pkg, { units, code, types }, versions) {
  const needs = [...ownedBy(pkg, code).flatMap((f) => [...units.get(f).jsNeeds]), ...ownedBy(pkg, types).flatMap((f) => [...units.get(f).typeNeeds])];
  const owners = new Set(needs.filter((need) => units.has(need)).map(ownerOf));
  owners.delete(pkg.name);
  return [...owners].sort().map((name) => ({ name, version: versions[name] }));
}

/** What the build opened and for whom: the step that rewrites Crew's imports reads the source paths from here. */
function entryList(plan) {
  return {
    entries: [...plan.entries].map(([source, { specifier, runtime, product, sites }]) => ({ specifier, source, runtime, usedBy: product ? 'product' : 'tests', sites, ...(LEAVING[source] ? { leaving: LEAVING[source] } : {}) })),
    testing: Object.fromEntries(Object.entries(TESTING).map(([pkg, files]) => [`${pkg}/testing`, files])),
    assets: Object.fromEntries(Object.entries(ASSETS).flatMap(([pkg, files]) => Object.entries(files).map(([as, file]) => [`${pkg}/${as}`, file]))),
    internal: [...plan.links].map(([source, runtime]) => ({ specifier: internalSpecifierOf(source), source, runtime })).sort((a, b) => (a.source < b.source ? -1 : 1)),
  };
}

/** The SDK counts by itself: `PLUGIN_API_VERSION` in its source. */
function sdkVersion(repoRoot) {
  const found = /PLUGIN_API_VERSION = \{ major: (\d+), minor: (\d+) \}/.exec(readText(repoRoot, 'shared/plugin-api/versions.ts'));
  if (!found) throw new Error('shared/plugin-api/versions.ts does not name PLUGIN_API_VERSION');
  return `${found[1]}.${found[2]}.0`;
}

const readText = (repoRoot, file) => readFileSync(path.join(repoRoot, file), 'utf8').replaceAll('\r\n', '\n');

function put(folder, file, text) {
  const target = path.join(folder, ...file.split('/'));
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, text);
}
