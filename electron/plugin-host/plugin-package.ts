/** Reads and unpacks the archive of a plugin package: the one way of the installer and of the owner's own versions. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { PluginManifest } from '../../shared/plugin-api';
import { packageProblems, readManifest, type PackageHost, type PackageProblem } from './package-check';
import { MAX_UNCOMPRESSED_BYTES, classifyArchivePath } from './plugin-archive';
import { readZipEntries, type ArchiveEntry } from '../../shared/node/zip-entries';

export interface ReadPackage {
  readonly manifest: PluginManifest;
  /** Their names have forward slashes and stay below the plugin's folder. */
  readonly entries: readonly ArchiveEntry[];
}

/** What a package holds, or the first reason why `host` does not take it; `name` is the archive's, for the message. */
export function readPackage(archive: Buffer, name: string, host: PackageHost): ReadPackage | { readonly problem: PackageProblem } {
  let all: ArchiveEntry[];
  try {
    all = [...readZipEntries(archive)];
  } catch (error) {
    return { problem: { reason: 'not-a-zip', message: `${name}: ${error instanceof Error ? error.message : String(error)}` } };
  }
  // Normalize separators (Windows PowerShell's Compress-Archive writes
  // backslash entry names), drop archive junk (Finder's __MACOSX and
  // resource forks, .DS_Store, stray Node module-type markers) and
  // refuse everything that could leave the plugin folder (zip-slip) or
  // is malformed.
  const entries: ArchiveEntry[] = [];
  for (const entry of all) {
    const classification = classifyArchivePath(entry.name);
    if (classification === 'unsafe') {
      return { problem: { reason: 'unsafe-entry', message: `The package contains an unsafe path: "${entry.name}".` } };
    }
    if (classification === 'ok') {
      entries.push({ ...entry, name: entry.name.replace(/\\/g, '/') });
    }
  }
  const read = readManifest(entries.find((entry) => entry.name === 'plugin.json')?.data.toString('utf8'));
  if ('problem' in read) {
    return read;
  }
  const [problem] = packageProblems(read.manifest, new Set(entries.map((entry) => entry.name)), host);
  return problem === undefined ? { manifest: read.manifest, entries } : { problem };
}

/** Writes the entries below `folder`; false when they expand beyond the limit. */
export async function unpackInto(folder: string, entries: readonly ArchiveEntry[]): Promise<boolean> {
  await fs.promises.mkdir(folder, { recursive: true });
  let total = 0;
  for (const entry of entries) {
    total += entry.data.length;
    if (total > MAX_UNCOMPRESSED_BYTES) {
      return false;
    }
    const file = path.join(folder, ...entry.name.split('/'));
    await fs.promises.mkdir(path.dirname(file), { recursive: true });
    // Linux and macOS start only a file with the execute bit; Windows takes the mode and ignores it.
    await fs.promises.writeFile(file, entry.data, { mode: entry.executable ? 0o755 : 0o644 });
  }
  return true;
}
