/** `kit.json`: which Drey a kit holds and the checksum of every file, so that one line in a consumer names all of it. */
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { sha256 } from './use-drey/kit.mjs';

/** Where each number stands: Drey has no list of its stored formats, every store writes its own. */
const FORMATS = {
  'app-config.json': 'shared/config/schema.ts',
  'vault-config.json': 'electron/vault-manager.ts',
  'workspace-config.json': 'electron/workspace/workspace-config-file.ts',
};
const VERSION_FIELD = /^ *(?:readonly )?version: (\d+);$/m;

/** The number of each stored file; a source that no longer says it stops the build instead of leaving the number out. */
export function storedFormats(repoRoot) {
  return Object.fromEntries(
    Object.entries(FORMATS).map(([name, source]) => {
      const found = VERSION_FIELD.exec(readFileSync(path.join(repoRoot, source), 'utf8').replaceAll('\r\n', '\n'));
      if (!found) throw new Error(`${source} does not say which number ${name} has: correct scripts/dev-kit/manifest.mjs`);
      return [name, Number(found[1])];
    }),
  );
}

/** The commit the kit is built from; `uncommitted` when the checkout holds more than that. */
export function commitOf(repoRoot) {
  const git = (...args) => {
    const run = spawnSync('git', args, { cwd: repoRoot, encoding: 'utf8', maxBuffer: 1 << 28 });
    if (run.status !== 0) throw new Error(`git ${args[0]} failed: ${run.stderr || run.error}`);
    return run.stdout.trim();
  };
  return {
    commit: git('rev-parse', 'HEAD'),
    committedAt: new Date(git('log', '-1', '--format=%cI')).toISOString(),
    buildNumber: Number(git('rev-list', '--count', 'HEAD')),
    uncommitted: git('status', '--porcelain') !== '',
  };
}

/** Every file below `folder`, sorted, with forward slashes. */
export function filesBelow(folder) {
  const files = readdirSync(folder, { withFileTypes: true, recursive: true }).filter((entry) => !entry.isDirectory());
  return files.map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)).replaceAll('\\', '/')).sort();
}

/** Writes `kit.json` over what lies in `kit` and returns it. */
export function writeManifest(kit, about) {
  const files = Object.fromEntries(filesBelow(kit).filter((file) => file !== 'kit.json').map((file) => [file, sha256(readFileSync(path.join(kit, file)))]));
  const manifest = { ...about, files };
  writeFileSync(path.join(kit, 'kit.json'), `${JSON.stringify(manifest, null, 1)}\n`);
  return manifest;
}
