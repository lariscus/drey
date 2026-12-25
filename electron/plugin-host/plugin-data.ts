/**
 * What a plugin's folder holds beside its package: the settings of the person and whatever else the plugin wrote
 * there. The installer leaves a list of the package's own files in the folder, so an upgrade can tell the two apart
 * and carries over everything that is not on it.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { atomicWriteFile, parseJsonObject, retryWhileHeld } from '../safe-file';

/** Written last, so a folder that has it is complete. No package can bring it: the installer drops dot files. */
const FILE_LIST = '.package-files.json';

/** `config.json` and the copies `PluginConfigStore` keeps beside it: the person's, whatever a package brings. */
const isSettings = (name: string): boolean => /^config\.json($|\.(corrupt|unread)-)/.test(name);

/** Windows takes two spellings for one file. */
const keyOf = (name: string): string => name.toLowerCase();

/** Lists the files of the package in its folder. */
export async function writeFileList(folder: string, files: readonly string[]): Promise<void> {
  await atomicWriteFile(path.join(folder, FILE_LIST), JSON.stringify({ files }));
}

/** The files of the package in `folder`, or null when it has no list: it is not complete, or an older Drey installed it. */
export async function readFileList(folder: string): Promise<readonly string[] | null> {
  const files = (await readJson(path.join(folder, FILE_LIST)))?.['files'];
  return Array.isArray(files) ? files.map(String) : null;
}

/**
 * The files of the package in `folder`, as far as they are there. Without a list, everything but the settings: an older
 * Drey installed it, and nobody can tell what the plugin wrote since.
 */
export async function filesOfPackage(folder: string): Promise<readonly string[]> {
  const listed = await readFileList(folder);
  const all = (await fs.promises.readdir(folder, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile());
  const names = all.map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/'));
  const packaged = listed === null ? null : new Set(listed.map(keyOf));
  return names.filter((name) => name !== FILE_LIST && !isSettings(name) && (packaged === null || packaged.has(keyOf(name)))).sort();
}

/**
 * Copies into `to` what the plugin and the person keep in `from`; `brought` are the files of the new package.
 * Without a list of the old package only its texts are left out, since Drey would read them. A second call copies
 * only what has changed since the first.
 */
export async function carryOver(from: string, to: string, brought: readonly string[]): Promise<void> {
  const old = (await readFileList(from)) ?? ['strings.en.json'];
  const packaged = new Set([FILE_LIST, ...old, ...brought].map(keyOf));
  await copyFiles(from, to, (name) => isSettings(name) || !packaged.has(keyOf(name)));
}

/**
 * Adds to `older` what the plugin saved in `newer` while `older` was away. A plugin that had not read its
 * settings yet then saved a file with one of them, so the two are put together, the newer value first.
 */
export async function addSaved(newer: string, older: string): Promise<void> {
  const name = 'config.json';
  const [saved, before] = await Promise.all([readJson(path.join(newer, name)), readJson(path.join(older, name))]);
  await copyFiles(newer, older, (file) => file !== name || before === null);
  if (before !== null && saved !== null) {
    await atomicWriteFile(path.join(older, name), JSON.stringify({ ...before, ...saved }, null, 2));
  }
}

async function readJson(file: string): Promise<Record<string, unknown> | null> {
  const raw = await retryWhileHeld(() => fs.promises.readFile(file, 'utf8')).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  const parsed = raw === null ? null : parseJsonObject(raw);
  return parsed !== null && 'value' in parsed ? parsed.value : null;
}

async function copyFiles(from: string, to: string, wanted: (name: string) => boolean): Promise<void> {
  for (const entry of await fs.promises.readdir(from, { recursive: true, withFileTypes: true })) {
    const source = path.join(entry.parentPath, entry.name);
    const name = path.relative(from, source).replaceAll('\\', '/');
    if (entry.isDirectory() || !wanted(name)) continue;
    const copy = path.join(to, name);
    if (!isSettings(name) && (await isSame(source, copy))) continue;
    await fs.promises.mkdir(path.dirname(copy), { recursive: true });
    await retryWhileHeld(() => (entry.isFile() ? fs.promises.copyFile(source, copy) : fs.promises.cp(source, copy, { recursive: true, force: true }))).catch(
      (error: NodeJS.ErrnoException) => {
        // The plugin runs on and may have removed the file since it was listed.
        if (error.code !== 'ENOENT') throw error;
      },
    );
  }
}

/** Whether `copy` was made from `source` as it is now, by size and time: a copy keeps the time on Windows. */
async function isSame(source: string, copy: string): Promise<boolean> {
  const [one, other] = await Promise.all([source, copy].map((file) => fs.promises.stat(file).catch(() => null)));
  return one != null && other != null && one.size === other.size && one.mtimeMs === other.mtimeMs;
}
