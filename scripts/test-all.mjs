#!/usr/bin/env node
/**
 * `npm run test:all` -- the release gate: lint, the typechecks (from scratch, no cache), import
 * cycles, the six Angular suites, the out-of-Angular suite, in that order,
 * stopping at the first that fails (what the `&&` line of package.json did
 * before req-910). A script so that the whole gate holds one place in the
 * machine-wide queue of test runs (`test-queue.mjs`) from its first step to
 * its last; the scripts it starts see that and do not queue again. It
 * prints the time per step, and the queue prints the time waited apart
 * from the time run.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadOptInSpecs } from './opt-in-specs.mjs';
import { kindOf } from './test-queue-core.mjs';
import { enterTestQueue } from './test-queue.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STEPS = ['lint', 'typecheck', 'cycles', 'test:app', 'test:plugins'];
/** The gate takes no word from an earlier run. */
const ARGS = { typecheck: ['--', '--no-cache'] };
const npmCli = process.env.npm_execpath?.endsWith('.js')
  ? process.env.npm_execpath
  : path.join(repoRoot, '.tools', 'node', 'node_modules', 'npm', 'bin', 'npm-cli.js');

await enterTestQueue('test:all', kindOf('test:all'));

// The full test runs the specs that do not run every time as well, whatever the caller set.
const optIn = (await loadOptInSpecs()).openRun(repoRoot, { full: true });
if (optIn.note) console.log(`test:all: ${optIn.note}`);
const timings = [];
for (const step of STEPS) {
  console.log(`\n=== ${step} ===`);
  const started = Date.now();
  const result = spawnSync(process.execPath, [npmCli, 'run', step, ...(ARGS[step] ?? [])], { cwd: repoRoot, stdio: 'inherit', env: { ...process.env, ...optIn.env } });
  timings.push({ step, seconds: (Date.now() - started) / 1000, ok: result.status === 0 });
  if (result.status !== 0) break;
}

console.log('\ntest:all  times');
for (const t of timings) console.log(`  ${t.step.padEnd(14)} ${t.seconds.toFixed(1).padStart(7)} s  ${t.ok ? 'ok' : 'FAILED'}`);
for (const step of STEPS.slice(timings.length)) console.log(`  ${step.padEnd(14)}       -    not run`);
console.log(`  ${'total'.padEnd(14)} ${timings.reduce((sum, t) => sum + t.seconds, 0).toFixed(1).padStart(7)} s`);
const optInLine = optIn.line();
if (optInLine) console.log(`  ${optInLine}`);
optIn.close();
process.exit(timings.length === STEPS.length && timings.every((t) => t.ok) ? 0 : 1);
