/** The consumer's side: the one line that names its Drey, and the places where types, specs and e2e look for it. */
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, rmSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Refusal, filesOfPackage, writeFiles } from './kit.mjs';

const PIN_FILE = 'drey-version.json';
const PIN = /^\d+\.\d+\.\d+[\w.-]*\+sha256\.[0-9a-f]{64}$/;

/** The Drey `drey-version.json` names; null without the file. */
export function readPin(project) {
  const file = path.join(project, PIN_FILE);
  if (!existsSync(file)) return null;
  let pin;
  try {
    pin = JSON.parse(readFileSync(file, 'utf8')).drey;
  } catch {
    pin = undefined;
  }
  if (typeof pin !== 'string' || !PIN.test(pin)) throw new Refusal(`${PIN_FILE} does not name a Drey. It looks like this: { "drey": "0.8.1+sha256.<64 digits>" }. use:drey <kit> --take writes it.`);
  return pin;
}

export function writePin(project, pin) {
  writeFileSync(path.join(project, PIN_FILE), `{ "drey": "${pin}" }\n`);
}

/** Says in `node_modules/@drey` which kit its packages are from. */
const MARK = '.kit';

/**
 * Links the kit: `.drey` is the kit's folder, and its packages are unpacked into `node_modules/@drey`. They are no
 * links, because Node looks for what a package needs from where the package really lies. Returns their manifests.
 */
export function linkKit(project, folder, pin) {
  const archives = path.join(folder, 'packages');
  const packages = readdirSync(archives).map((archive) => filesOfPackage(path.join(archives, archive)));
  unpackPackages(project, packages, pin);
  const link = path.join(project, '.drey');
  const there = lstatSync(link, { throwIfNoEntry: false });
  if (there?.isSymbolicLink()) removeLink(link);
  else if (there) throw new Refusal(`${link} is in the way: it is not the link use:drey makes. Move it away.`);
  symlinkSync(folder, link, 'junction');
  return packages.map(manifestOf);
}

const manifestOf = (files) => JSON.parse(files.get('package.json')().toString('utf8'));

function unpackPackages(project, packages, pin) {
  const modules = path.join(project, 'node_modules');
  const scope = path.join(modules, '@drey');
  const mark = path.join(scope, MARK);
  if (lstatSync(modules, { throwIfNoEntry: false })?.isSymbolicLink()) {
    if (existsSync(mark) && readFileSync(mark, 'utf8') === pin) return;
    throw new Refusal(`${modules} is a link to ${realpathSync(modules)}, which has another Drey. Run use:drey there, or give this project a node_modules of its own.`);
  }
  rmSync(scope, { recursive: true, force: true });
  for (const files of packages) writeFiles(files, path.join(modules, ...manifestOf(files).name.split('/')));
  writeFileSync(mark, pin);
}

function removeLink(link) {
  try {
    unlinkSync(link);
  } catch {
    rmdirSync(link); // a junction whose target is gone
  }
}

const installedVersion = (project, name) => {
  for (let at = project; ; at = path.dirname(at)) {
    const file = path.join(at, 'node_modules', ...name.split('/'), 'package.json');
    if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8')).version;
    if (path.dirname(at) === at) return null;
  }
};

/** What the project still has to install itself, each as `name@range`. */
export function stillNeeded(project, packages, electron) {
  const needs = new Map();
  for (const { dependencies = {}, peerDependencies = {}, peerDependenciesMeta = {} } of packages) {
    for (const [name, range] of Object.entries({ ...dependencies, ...peerDependencies })) if (!name.startsWith('@drey/') && !peerDependenciesMeta[name]?.optional) needs.set(name, range);
  }
  const missing = [...needs].filter(([name]) => installedVersion(project, name) === null).map(([name, range]) => `${name}@${range}`);
  return installedVersion(project, 'electron') === electron ? missing : [...missing, `electron@${electron}`];
}
