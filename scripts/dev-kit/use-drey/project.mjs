/** The consumer's side: the one line that names its Drey, and the places where types, specs and e2e look for it. */
import { existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync, rmSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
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
 * Links the kit: `.drey-kit` is the kit's folder, and its packages are unpacked into `node_modules/@drey`. They are no
 * links, because Node looks for what a package needs from where the package really lies.
 */
export function linkKit(project, folder, pin) {
  const archives = path.join(folder, 'packages');
  const packages = readdirSync(archives).map((archive) => filesOfPackage(path.join(archives, archive)));
  unpackPackages(project, packages, pin);
  const link = path.join(project, '.drey-kit');
  const there = lstatSync(link, { throwIfNoEntry: false });
  if (there?.isSymbolicLink()) removeLink(link);
  else if (there) throw new Refusal(`${link} is in the way: it is not the link use:drey makes. Move it away.`);
  symlinkSync(folder, link, 'junction');
}

/**
 * Removes a `.drey` that links into the kits folder: `.drey` is where a workspace keeps its files, and they would be
 * written into the shared kit through it. A real folder, or a link elsewhere, is the project's. Says whether it did.
 */
export function removeLinkAsDrey(project, kits) {
  const link = path.join(project, '.drey');
  if (!lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink()) return false;
  const inside = path.relative(path.resolve(kits), path.resolve(project, readlinkSync(link)));
  if (inside === '' || inside.startsWith('..') || path.isAbsolute(inside)) return false;
  removeLink(link);
  return true;
}

const DOCS = '.drey-docs';
/** Keeps the folder out of Git without a line in the project's own `.gitignore`, and tells whose folder it is. */
const DOCS_IGNORED = '# Written by use:drey, which replaces this folder.\n*\n';

/**
 * Copies the guide of the kit into the project. A link would lead out of it, and an agent that may read only its project
 * could not follow. A folder of that name that `use:drey` did not write stays, and is named.
 */
export function copyDocs(project, files) {
  const folder = path.join(project, DOCS);
  const there = lstatSync(folder, { throwIfNoEntry: false });
  const mark = path.join(folder, '.gitignore');
  if (there?.isSymbolicLink()) removeLink(folder);
  else if (there && !(existsSync(mark) && readFileSync(mark, 'utf8') === DOCS_IGNORED)) throw new Refusal(`${folder} is in the way: use:drey writes the guide there and did not make this one. Move it away.`);
  rmSync(folder, { recursive: true, force: true });
  const docs = [...files].filter(([name]) => name.startsWith('docs/')).map(([name, read]) => [name.slice('docs/'.length), read]);
  writeFiles(new Map([...docs, ['.gitignore', () => DOCS_IGNORED]]), folder);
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

/**
 * What the project still has to install itself, each as `name@version`: what `needs` lists (the `devDependencies` of the
 * kit's example, at the versions the kit was made with), and Electron in exactly the version this Drey runs in.
 */
export function stillNeeded(project, needs, electron) {
  const missing = Object.entries(needs)
    .filter(([name]) => name !== 'electron' && installedVersion(project, name) === null)
    .map(([name, version]) => `${name}@${version}`);
  return installedVersion(project, 'electron') === electron ? missing : [...missing, `electron@${electron}`];
}
