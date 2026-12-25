/**
 * A project outside the repository that uses a kit, for the check. Packages from npm are found one folder up, through a
 * link to the repository's `node_modules`, so nothing is installed and nothing written there.
 *
 *   <temp>/node_modules    -> the repository's (junction)
 *   <temp>/kits/           the kits of this "machine"
 *   <temp>/project/        a copy of the kit's example, with the kit's own use-drey.mjs
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, realpathSync, rmSync, symlinkSync, unlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function makeProject(repoRoot, kitFolder) {
  const temp = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'drey-outside-')));
  const project = path.join(temp, 'project');
  const installed = path.join(temp, 'node_modules');
  symlinkSync(realpathSync(path.join(repoRoot, 'node_modules')), installed, 'junction');
  cpSync(path.join(kitFolder, 'example'), project, { recursive: true });
  cpSync(path.join(kitFolder, 'use-drey.mjs'), path.join(project, 'tools', 'use-drey.mjs'));
  const env = { ...process.env, DREY_KITS_DIR: path.join(temp, 'kits') };
  return {
    folder: project,
    /** Runs a script in the project, one of a package by its path below `node_modules`. */
    run(script, args = [], options = {}) {
      const file = existsSync(path.join(project, script)) ? script : path.join(installed, script);
      return spawnSync(process.execPath, [file, ...args], { cwd: project, env, encoding: 'utf8', ...options });
    },
    remove() {
      for (const link of [path.join(project, '.drey-kit'), installed]) if (existsSync(link)) unlinkSync(link); // before anything walks through them
      rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}
