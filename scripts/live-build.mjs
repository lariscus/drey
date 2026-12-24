#!/usr/bin/env node
/**
 * req-1012: makes the live home's self-contained build of one commit (`scripts/live/slot-build.mjs`).
 *
 *   node scripts/live-build.mjs <sha|HEAD> [--home <dir>] [--force]
 *
 * Builds from this checkout's `node_modules` and `.tools` (refused when the commit's lockfile differs, unless
 * `--force`); no network, no release gate. The first build also names this repository the live home's source.
 * It holds the launcher's lock while it works: no switch and no second build runs beside it.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { liveHomeFor, logTo, mainCheckoutOf, parseArgs } from './live/live-cli.mjs';
import { LiveHome } from './live/live-home.mjs';
import { gitRun } from './live/live-git.mjs';
import { holding, LauncherLock } from './live/live-lock.mjs';
import { LiveProcesses } from './live/live-proc.mjs';
import { buildSlot } from './live/slot-build.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SOURCE = path.dirname(HERE);

async function main() {
  const { args, flags } = parseArgs(['build', ...process.argv.slice(2)]);
  if (args[0] === undefined) {
    throw new Error('usage: node scripts/live-build.mjs <sha|HEAD> [--home <dir>] [--force]');
  }
  const home = new LiveHome(liveHomeFor(flags, HERE));
  await holding(new LauncherLock(home.root, { procs: new LiveProcesses() }), 'build', () => build(home, args[0], flags.force === true));
}

async function build(home, sha, force) {
  const state = home.read();
  if (state.source.repo === null) {
    home.write({ ...state, source: { ...state.source, repo: mainCheckoutOf(SOURCE) } });
  }
  const manifest = await buildSlot({ home, source: SOURCE, git: gitRun(SOURCE), sha, force, log: logTo(home) });
  console.log(`${manifest.sha} -> ${home.slotDir(manifest.sha)}`);
}

main().catch((error) => {
  console.error(`live-build: ${error.message}`);
  process.exitCode = 1;
});
