#!/usr/bin/env node
/**
 * `npm run test:plugins [-- <vitest args...>]` -- the whole out-of-Angular
 * suite (vitest.plugins.config.mts): `electron/`, `shared/`, `plugins/`,
 * `packages/`, `scripts/`. A script since req-910, where it was a plain
 * `vitest run` line: the suite is a gate and waits its turn in the
 * machine-wide queue of test runs (`test-queue.mjs`). One scope's specs
 * are `npm run test:plugin -- <id>`.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadOptInSpecs, vitestFilters } from './opt-in-specs.mjs';
import { kindOf } from './test-queue-core.mjs';
import { enterTestQueue } from './test-queue.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

await enterTestQueue('test:plugins', kindOf('test:plugins', args));

const optIn = (await loadOptInSpecs()).openRun(repoRoot, { filters: vitestFilters(args) });
const result = spawnSync(
  process.execPath,
  [path.join('node_modules', 'vitest', 'vitest.mjs'), 'run', '--config', 'vitest.plugins.config.mts', ...args],
  { stdio: 'inherit', cwd: repoRoot, env: { ...process.env, ...optIn.env } },
);
const optInLine = optIn.line();
if (optInLine) console.log(`\n ${optInLine}\n`);
optIn.close();
process.exit(result.status ?? 1);
