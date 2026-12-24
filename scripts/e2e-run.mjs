#!/usr/bin/env node
/**
 * `npm run e2e:run [-- <playwright args>]` (also the last step of `npm run e2e`): Playwright
 * on the current build, inside the machine-wide test queue (`test-queue.mjs`; owner 2026-12-20). On the config's
 * workers the run is heavy, alone on the machine; with one worker it is light (`kindOfE2e`). The arguments go to
 * `playwright test` unchanged; the exit code is Playwright's. `DREY_TEST_QUEUE=off` is the owner's switch.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { kindOfE2e } from './test-queue-core.mjs';
import { enterTestQueue } from './test-queue.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);

await enterTestQueue(`e2e:run ${args.join(' ')}`.trim(), kindOfE2e(args, process.env));
const r = spawnSync(process.execPath, [path.join(repoRoot, 'node_modules', '@playwright', 'test', 'cli.js'), 'test', ...args], { cwd: repoRoot, stdio: 'inherit' });
process.exit(r.status ?? 1);
