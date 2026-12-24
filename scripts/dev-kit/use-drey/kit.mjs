/** A dev kit as a consumer finds it, a folder or an archive: read, checked against its own list, and named in one line. */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { tarEntries } from '../../tar-entries.mjs';

/** Said to the person who ran the command, without a stack. */
export class Refusal extends Error {}

export const sha256 = (data) => createHash('sha256').update(data).digest('hex');

/**
 * Opens the kit at `from` and checks every file. Returns its manifest, its pin (`<version>+sha256.<hash of kit.json>`,
 * which through the manifest's checksums stands for every byte of it) and its files.
 */
export function openKit(from) {
  if (!existsSync(from)) throw new Refusal(`There is no kit at ${from}.`);
  const files = statSync(from).isDirectory() ? filesOfFolder(from) : filesOfArchive(from);
  const listed = files.get('kit.json');
  if (listed === undefined) throw new Refusal(`${from} is not a dev kit of Drey: it holds no kit.json.`);
  const manifest = parsed(listed(), from);
  const wrong = damage(manifest.files, files);
  if (wrong !== null) throw new Refusal(`The kit at ${from} is damaged: ${wrong}. Get it again.`);
  return { manifest, pin: `${manifest.drey}+sha256.${sha256(listed())}`, files };
}

function parsed(data, from) {
  try {
    const manifest = JSON.parse(data.toString('utf8'));
    if (typeof manifest.drey === 'string' && typeof manifest.files === 'object' && manifest.files !== null) return manifest;
  } catch {
    // said below
  }
  throw new Refusal(`The kit at ${from} is damaged: its kit.json cannot be read. Get it again.`);
}

/** The first thing that does not match, in words; null when all does. */
function damage(expected, files) {
  for (const [name, hash] of Object.entries(expected)) {
    const read = files.get(name);
    if (read === undefined) return `${name} is missing`;
    if (sha256(read()) !== hash) return `${name} is not the file it was built with`;
  }
  const foreign = [...files.keys()].find((name) => name !== 'kit.json' && !(name in expected));
  return foreign === undefined ? null : `${foreign} does not belong to it`;
}

function filesOfFolder(folder) {
  const entries = readdirSync(folder, { withFileTypes: true, recursive: true }).filter((entry) => !entry.isDirectory());
  return new Map(
    entries.map((entry) => {
      const file = path.join(entry.parentPath, entry.name);
      return [path.relative(folder, file).replaceAll('\\', '/'), () => readFileSync(file)];
    }),
  );
}

/** Everything lies below one folder in the archive, as in the packages of npm. */
function filesOfArchive(archive) {
  try {
    return new Map([...tarEntries(gunzipSync(readFileSync(archive)))].map(({ name, data }) => [insideOf(name), () => data]));
  } catch (error) {
    throw new Refusal(`The archive ${archive} is damaged: it cannot be unpacked (${error.message}). Get it again.`);
  }
}

/** The name without its first folder. A name that leads out of the archive is refused before anything is written. */
function insideOf(name) {
  const inside = name.split('/').slice(1);
  if (inside.length === 0 || inside.some((part) => part === '' || part === '..' || part === '.' || /[:\\]/.test(part))) throw new Error(`it names the path ${name}`);
  return inside.join('/');
}

/** Writes `files` (name to reader) below `folder`. */
export function writeFiles(files, folder) {
  for (const [name, read] of files) {
    const target = path.join(folder, ...name.split('/'));
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, read());
  }
}

/** The files of an npm archive: name inside the package to reader. */
export const filesOfPackage = filesOfArchive;
