#!/usr/bin/env node
/**
 * `npm run test:app [-- <spec>...]` -- the Angular suites.
 *
 * Without a spec it runs all six, in the order of the table, each
 * `ng test <suite> --watch=false`, and stops at the first that fails: what
 * the `&&` chain of package.json did before D-168, and what `npm run
 * test:all` gets when it calls `npm run test:app` without a spec. With one
 * or more specs it runs only the suite each belongs to, once per suite,
 * with `--include` for its specs.
 *
 * Why a script: npm hands extra arguments to the end of the whole script
 * line, so an `--include` reached only the last suite of the chain
 * (markdown-surface), which found nothing and exited 1 -- after four
 * suites had run in full. The option is refused with the working form now,
 * and so is a path that is no spec file of this checkout or sits under no
 * suite's folder. The rules are in `test-app-plan.mjs`, specced beside it.
 */
import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runTestApp } from './test-app-plan.mjs';
import { kindOf } from './test-queue-core.mjs';
import { enterTestQueue } from './test-queue.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// All six suites are a gate; a run scoped to specs takes a light slot (req-910).
const specs = process.argv.slice(2);
const status = await runTestApp(specs, {
  repoRoot,
  enter: () => enterTestQueue(specs.length ? `test:app ${specs.join(' ')}` : 'test:app', kindOf('test:app', specs)),
  isFile: (rel) => {
    try {
      return statSync(path.join(repoRoot, rel)).isFile();
    } catch {
      return false;
    }
  },
  run: (ngArgs) =>
    spawnSync(process.execPath, [path.join('node_modules', '@angular', 'cli', 'bin', 'ng.js'), 'test', ...ngArgs], {
      cwd: repoRoot,
      stdio: 'inherit',
    }).status,
  say: (line) => console.log(line),
  warn: (line) => console.error(line),
});
process.exit(status);
