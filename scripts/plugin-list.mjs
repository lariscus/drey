/**
 * Adds a plugin's package to the publisher's list, or renews its entry (`specs/plugin-list.md`):
 *
 *   node scripts/plugin-list.mjs <folder of the list's repository> <package.zip> ["One line about the plugin"]
 *
 * It puts the package in `packages/`, where it may lie already, and writes `plugins.json`. Name, version and what the
 * plugin needs come from the `plugin.json` in the package. The line is only needed once: a renewed entry keeps the one
 * it has. Commit and push are yours.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { zipEntries } from './zip-entries.mjs';

const LIST = 'plugins.json';

/** Returns the entry it wrote. */
function putOnList(repository, zip, line) {
  const archive = readFileSync(zip);
  const manifestFile = [...zipEntries(archive)].find(({ name }) => name === 'plugin.json');
  if (manifestFile === undefined) {
    throw new Error(`${zip} has no plugin.json at its root`);
  }
  const { id, name, version, apiVersion, requires, description } = JSON.parse(manifestFile.data.toString('utf8'));
  const file = `packages/${id}-${version}.zip`;
  if (!/^packages\/[a-z][a-z0-9-]+-[A-Za-z0-9._-]+\.zip$/.test(file)) {
    throw new Error(`id "${id}" and version "${version}" make no file name`);
  }

  const listFile = path.join(repository, LIST);
  const list = existsSync(listFile) ? JSON.parse(readFileSync(listFile, 'utf8')) : { format: 1, plugins: [] };
  const at = list.plugins.findIndex((plugin) => plugin.id === id);
  const old = list.plugins[at];
  const about = line ?? old?.description ?? description;
  if (typeof about !== 'string') {
    throw new Error(`${id} is new and its plugin.json has no description: give the line`);
  }
  const entry = {
    id,
    name,
    description: about,
    version,
    requires: requires ?? { sdk: `${apiVersion}.0` },
    file,
    size: archive.length,
    sha256: createHash('sha256').update(archive).digest('hex'),
  };
  if (old?.version === version && old.sha256 !== entry.sha256) {
    throw new Error(`${name} ${version} is on the list with another content: no Drey that has it would offer this one. Raise the version in its plugin.json`);
  }
  mkdirSync(path.join(repository, 'packages'), { recursive: true });
  writeFileSync(path.join(repository, file), archive);
  if (old !== undefined && old.file !== file) {
    // Git keeps it; a Drey that reads an older list takes the package from the same older commit.
    rmSync(path.join(repository, old.file), { force: true });
  }
  list.plugins.splice(at === -1 ? list.plugins.length : at, 1, entry);
  writeFileSync(listFile, `${JSON.stringify(list, null, 2)}\n`);
  return entry;
}

const [repository, zip, line] = process.argv.slice(2);
if (zip === undefined) {
  console.error('usage: node scripts/plugin-list.mjs <folder of the list\'s repository> <package.zip> ["One line about the plugin"]');
  process.exit(2);
}
const { name, version, file } = putOnList(path.resolve(repository), path.resolve(zip), line);
console.log(`${name} ${version} is on the list as ${file}. Commit plugins.json and packages/ together.`);
