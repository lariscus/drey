/**
 * The npm packages the built Drey loads at run time, found by reading the built files: the renderer is bundled, and of
 * the packages Drey's `package.json` names most are only in there.
 */
import { cpSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import path from 'node:path';
import ts from 'typescript';

/** What a package carries and never loads; node-pty's list is the one of `electron-builder.yml`. */
const NEVER_LOADED = [
  /\.(?:map|pdb|md|markdown|ts|mts|cts|tsbuildinfo)$/i,
  /\/node_modules\/node-pty\/(?:deps|src|third_party|scripts|typings|build|node-addon-api)(?:\/|$)/,
  /\/node_modules\/node-pty\/binding\.gyp$/,
  /\/node_modules\/node-pty\/prebuilds\/[^/]+\/winpty/,
  /\/node_modules\/node-pty\/lib\/.*\.test\.js$/,
  /\/node_modules\/@mixmark-io\/domino\/test(?:\/|$)/,
  /\/\.bin(?:\/|$)/,
];
const PREBUILDS = /\/node_modules\/node-pty\/prebuilds\/([^/]+)/;

export function isLoaded(file, platform = `${process.platform}-${process.arch}`) {
  const name = file.replaceAll('\\', '/');
  if (/(?:^|\/)licen[cs]e[^/]*$/i.test(name)) return true;
  const prebuilt = PREBUILDS.exec(name);
  return !NEVER_LOADED.some((pattern) => pattern.test(name)) && (prebuilt === null || prebuilt[1] === platform);
}

const packageNameOf = (specifier) => specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1).join('/');

/** Loaded by a path or a name worked out first (node-pty, the dictionaries of `electron/spell-engine.ts`). */
const NAMED_BY_TEXT = /require\.resolve\(\s*['"]([^'"./][^'"]*)['"]|['"](dictionary-[a-z]+)['"]/g;

/** The packages the scripts below `folder` load. A plugin's window side is bundled and names none. */
export function packagesNamedIn(folder) {
  const names = new Set();
  for (const entry of readdirSync(folder, { withFileTypes: true, recursive: true })) {
    const file = path.join(entry.parentPath, entry.name);
    if (!entry.isFile() || !/\.[cm]?js$/.test(entry.name) || /[\\/]renderer[\\/]/.test(file)) continue;
    const text = readFileSync(file, 'utf8');
    for (const { fileName } of ts.preProcessFile(text, true, true).importedFiles) if (/^[@\w]/.test(fileName) && !fileName.includes(':') && !isBuiltin(fileName)) names.add(packageNameOf(fileName));
    for (const [, resolved, dictionary] of text.matchAll(NAMED_BY_TEXT)) names.add(dictionary ?? packageNameOf(resolved));
  }
  return names;
}

const manifestIn = (folder) => JSON.parse(readFileSync(path.join(folder, 'package.json'), 'utf8'));

/** The folder Node finds `name` in, seen from `from`; null when it is not installed. */
function installed(name, from, root) {
  for (let at = from; at.startsWith(root); at = path.dirname(at)) {
    const folder = path.join(at, 'node_modules', name);
    if (existsSync(path.join(folder, 'package.json'))) return folder;
  }
  return null;
}

/** `names` with all they depend on, as folders below `root`. */
export function closureOf(names, where) {
  const root = path.resolve(where);
  const folders = new Set();
  const open = [...names].map((name) => ({ name, from: root, optional: false }));
  while (open.length > 0) {
    const { name, from, optional } = open.pop();
    const folder = installed(name, from, root);
    if (folder === null) {
      if (optional) continue;
      throw new Error(`the built Drey loads ${name}, which is not installed`);
    }
    if (folders.has(folder)) continue;
    folders.add(folder);
    const { dependencies = {}, optionalDependencies = {} } = manifestIn(folder);
    for (const need of Object.keys({ ...dependencies, ...optionalDependencies })) open.push({ name: need, from: folder, optional: need in optionalDependencies });
  }
  return [...folders].sort();
}

/**
 * Copies what `into/dist-electron` loads and returns the names of the packages. Only what Drey ships counts: a package
 * that its `dependencies` do not bring is a tool of the checkout, whatever file names it.
 */
export function copyRuntimeModules(from, into) {
  const stage = path.resolve(from);
  const { dependencies } = manifestIn(stage);
  const shipped = new Set(closureOf(Object.keys(dependencies), stage));
  const named = [...packagesNamedIn(path.join(into, 'dist-electron'))];
  const folders = closureOf(named.filter((name) => shipped.has(path.join(stage, 'node_modules', name))), stage);
  for (const folder of folders) {
    const nested = path.join(folder, 'node_modules');
    const kept = (file) => !file.startsWith(nested) && isLoaded(file);
    cpSync(folder, path.join(into, path.relative(stage, folder)), { recursive: true, dereference: true, filter: kept });
  }
  return folders.map((folder) => path.relative(path.join(stage, 'node_modules'), folder).replaceAll('\\', '/'));
}
