/** `use:drey` in words: which kit, whether it is the one the project names, and what is left to do. */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { Refusal, openKit } from './kit.mjs';
import { folderOf, kitsFolder, storeKit } from './kit-store.mjs';
import { writeProject } from './new-project.mjs';
import { copyDocs, linkKit, readPin, removeLinkAsDrey, stillNeeded, writePin } from './project.mjs';

export const USAGE = `use:drey                 links the Drey that drey-version.json names, when this machine has it
use:drey <kit>           takes that Drey from a kit (a folder or the .tgz)
use:drey <kit> --take    takes whatever Drey the kit holds and writes it into drey-version.json
use:drey <kit> --new <folder> --id <id> --name <name>
                         writes the start of a plugin into a new folder`;

/** As `PLUGIN_ID_PATTERN` of the SDK. */
const PLUGIN_ID = /^[a-z][a-z0-9-]{1,63}$/;

/** Runs the command for `project` and returns the lines to print. Throws a `Refusal` when it changed nothing. */
export function useDrey({ project, args, kits = kitsFolder(), platform = `${process.platform}-${process.arch}` }) {
  if (args.includes('--new')) return newProject(project, args);
  const unknown = args.filter((arg) => arg.startsWith('--') && arg !== '--take');
  const [from, ...more] = args.filter((arg) => !arg.startsWith('--'));
  if (unknown.length > 0 || more.length > 0) throw new Refusal(`I do not know ${[...unknown, ...more].join(' ')}.\n${USAGE}`);
  const wanted = readPin(project);
  const kit = from === undefined ? storedKit(wanted, kits) : givenKit(path.resolve(project, from), wanted, args.includes('--take'));
  if (kit.manifest.platform !== platform) throw new Refusal(`This kit is for ${kit.manifest.platform}, and this machine is ${platform}.`);
  const needs = needsOf(kit);
  copyDocs(project, kit.files);
  linkKit(project, storeKit(kit, kits), kit.pin);
  const removed = removeLinkAsDrey(project, kits);
  if (kit.pin !== wanted) writePin(project, kit.pin);
  const lines = report(kit, wanted, stillNeeded(project, needs, kit.manifest.electron));
  return removed ? [...lines, 'The link .drey to a kit is removed. In .gitignore, name .drey-kit instead of .drey: .drey is where a workspace keeps its files.'] : lines;
}

function newProject(project, [from, ...rest]) {
  const wanted = Object.fromEntries(['--new', '--id', '--name'].map((flag) => [flag.slice(2), rest[rest.indexOf(flag) + 1]]));
  const known = rest.length === 6 && ['--new', '--id', '--name'].every((flag) => rest.indexOf(flag) % 2 === 0);
  if (!known || !PLUGIN_ID.test(wanted.id)) throw new Refusal(`A new plugin needs a kit, a folder, an id of small letters, digits and hyphens, and a name.\n${USAGE}`);
  return writeProject(openKit(path.resolve(project, from)), path.resolve(project, wanted.new), wanted);
}

/** The kit's one list of what a plugin's project installs from npm. */
function needsOf({ files }) {
  const example = files.get('example/package.json');
  if (example === undefined) throw new Refusal('The kit holds no example/package.json. Get it again.');
  return JSON.parse(example().toString('utf8')).devDependencies;
}

function storedKit(wanted, kits) {
  if (wanted === null) throw new Refusal(`This project does not say which Drey it uses.\n${USAGE}`);
  const folder = folderOf(wanted, kits);
  if (!existsSync(folder)) throw new Refusal(`This machine does not have Drey ${nameOf(wanted)} yet. Get its dev kit and run use:drey <kit>.`);
  const kit = openKit(folder);
  if (kit.pin !== wanted) throw new Refusal(`${folder} holds another Drey than its name says. Delete it and run use:drey <kit>.`);
  return kit;
}

function givenKit(from, wanted, take) {
  const kit = openKit(from);
  if (take || kit.pin === wanted) return kit;
  if (wanted === null) throw new Refusal(`This project does not say which Drey it uses. use:drey <kit> --take writes ${nameOf(kit.pin)} into drey-version.json.`);
  throw new Refusal(`The kit is Drey ${nameOf(kit.pin)}, and drey-version.json names ${nameOf(wanted)}. To change to the kit's: use:drey <kit> --take.`);
}

/** Version and the start of the checksum: two kits of one version differ in the latter. */
const nameOf = (pin) => pin.replace(/\+sha256\.(.{12}).*/, ' ($1)');

function report({ manifest, pin }, wanted, needed) {
  const lines = [`Drey ${nameOf(pin)}, SDK ${manifest.sdk}, is linked${pin === wanted ? '' : ' and written into drey-version.json'}.`, 'The guide for plugin authors is in .drey-docs/.'];
  if (manifest.uncommitted) lines.push('It was built from uncommitted changes: do not commit this drey-version.json.');
  if (needed.length > 0) lines.push(`Still to install here: npm install --save-dev ${needed.map((name) => `"${name}"`).join(' ')}`, 'and use:drey once more: npm removes packages it did not install itself.');
  return lines;
}
