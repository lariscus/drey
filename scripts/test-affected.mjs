#!/usr/bin/env node
/**
 * `npm run test:affected [-- <base-ref>] [--dry]` -- what a roadmap row
 * runs instead of the release gate (req-354). Selects the checks the
 * change can affect (see `test-affected-plan.mjs` for the rules and the
 * fallbacks), prints the selection with a reason per step, runs it, prints
 * the time per step and exits non-zero when any step failed. `--dry` stops
 * after the selection. The full gate stays `npm run test:all`: once per
 * block of merged rows, and before `npm run pack` (prepack).
 *
 * Base ref: the fork point, the merge-base with `main` (then
 * `origin/main`); a branch
 * name given as the argument becomes its merge-base with HEAD, a SHA is
 * taken as given (`changed-files.mjs`). The changed files are the commits
 * since the base plus uncommitted and untracked changes. `--root <dir>`
 * (with `--dry` only) reads another checkout's change and tree without
 * writing to it: the selection these scripts would make there.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE_BRANCHES, changedSince, git, resolveBaseChoice } from './changed-files.mjs';
import { catalogNamersInRepo } from './test-affected-catalog.mjs';
import { promiseShapedChange, runtimeUnchanged } from './test-affected-change.mjs';
import { loadOptInSpecs } from './opt-in-specs.mjs';
import { buildImportGraph, findMentions, findTreeReaders, readAngularSuites, reachCovers } from './test-affected-graph.mjs';
import { planAffected } from './test-affected-plan.mjs';
import { typecheckedSuitesInRepo } from './test-affected-typecheck.mjs';
import { kindOfPlan } from './test-queue-core.mjs';
import { enterTestQueue } from './test-queue.mjs';

const args = process.argv.slice(2);
const dry = args.includes('--dry');
const rootAt = args.indexOf('--root');
if (rootAt >= 0 && !dry) {
  console.error('test:affected: --root reads another checkout and is for --dry only');
  process.exit(2);
}
const repoRoot = rootAt >= 0 ? path.resolve(args[rootAt + 1]) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const explicitBase = args.find((a, i) => !a.startsWith('--') && i !== rootAt + 1);

const choice = resolveBaseChoice(repoRoot, explicitBase);
if (choice === null) {
  console.error(`test:affected: no base ref found (${BASE_BRANCHES.join(', ')}); pass one`);
  process.exit(2);
}
const { base } = choice;
const gitIn = (...a) => git(repoRoot, ...a);
const readText = (f) => (existsSync(path.join(repoRoot, f)) ? readFileSync(path.join(repoRoot, f), 'utf8') : null);
const memo = (fn) => {
  const seen = new Map();
  return (key) => (seen.has(key) ? seen.get(key) : seen.set(key, fn(key)).get(key));
};
let typescript = null;
const loadTypeScript = () => (typescript ??= createRequire(path.join(repoRoot, 'package.json'))('typescript'));
const { changed, deleted } = changedSince(repoRoot, base);

const optIn = await loadOptInSpecs();
const graph = buildImportGraph(repoRoot);
const angularSuites = readAngularSuites(repoRoot, graph.files);
const typechecked = typecheckedSuitesInRepo(repoRoot, angularSuites);
const suites = angularSuites.map((suite) => {
  const reach = (typechecked.has(suite.name) ? graph.value : graph).reachFrom(suite.specs);
  const dirs = new Set([...reach].map((f) => path.posix.dirname(f)));
  return { ...suite, reach, dirs };
});
const treeReaders = findTreeReaders(repoRoot, graph.files, optIn.isOptIn);

const plan = planAffected([...changed], {
  importersOf: graph.importersOf,
  angularSuiteNames: suites.map((s) => s.name),
  typecheckedSuites: typechecked,
  angularSuitesFor: (p) =>
    suites.filter((s) => reachCovers(s.reach, s.dirs, p) || s.extraRoots.some((r) => r === p)).map((s) => s.name),
  treeReaders,
  mentions: (name) => findMentions(repoRoot, graph.files, name),
  deleted,
  promiseShapedChange: (file) => promiseShapedChange(gitIn, base, file),
  catalogNamers: catalogNamersInRepo({ graph, gitFn: gitIn, base, readText }),
  runtimeUnchanged: memo((file) => runtimeUnchanged({ ts: loadTypeScript, gitFn: gitIn, base, file, readText })),
  optIn: optIn.deciderOf(repoRoot, graph),
});

console.log(`test:affected  base ${base.slice(0, 10)} (${choice.how})  ${changed.size} changed file(s)`);
for (const step of plan.steps) console.log(`  ${step.id.padEnd(26)} ${step.reason}`);
const vitestStep = plan.steps.find((s) => s.id === 'vitest');
// All of the opt-in specs in a full run, the ones that reach the change in a related one.
const optInRun = vitestStep?.optIn ? optIn.openRun(repoRoot, { decision: vitestStep.optIn, all: vitestStep.mode === 'full' }) : null;
if (optInRun?.note) console.log(`  ${''.padEnd(26)} ${optInRun.note}`);
if (dry) {
  optInRun?.close();
  process.exit(0);
}

// A plan with a suite in it is a gate and waits its turn in the machine-wide
// queue (req-910); the step times below start when the wait is over.
await enterTestQueue('test:affected', kindOfPlan(plan.steps));

const nodeArgs = (script, ...rest) => [path.join(repoRoot, 'node_modules', script), ...rest];
const npmCli = process.env.npm_execpath?.endsWith('.js')
  ? process.env.npm_execpath
  : path.join(repoRoot, '.tools', 'node', 'node_modules', 'npm', 'bin', 'npm-cli.js');
const vitestBase = nodeArgs('vitest/vitest.mjs');

function commandFor(step) {
  switch (step.id) {
    case 'typecheck':
    case 'cycles':
      return [process.execPath, [npmCli, 'run', step.id]];
    case 'lint':
      return [process.execPath, [path.join(repoRoot, 'scripts', 'lint.mjs'), ...(step.files === 'all' ? [] : step.files)]];
    case 'vitest':
      return [
        process.execPath,
        step.mode === 'full'
          ? [...vitestBase, 'run', '--config', 'vitest.plugins.config.mts']
          : [...vitestBase, 'related', '--run', '--passWithNoTests', '--config', 'vitest.plugins.config.mts', ...step.files],
      ];
    default:
      return [process.execPath, nodeArgs('@angular/cli/bin/ng.js', 'test', step.suite, '--watch=false')];
  }
}

const timings = [];
let failed = false;
for (const step of plan.steps) {
  if (step.id === 'lint' && step.files !== 'all' && !step.files.every((f) => existsSync(path.join(repoRoot, f)))) {
    step.files = step.files.filter((f) => existsSync(path.join(repoRoot, f)));
  }
  const [cmd, cmdArgs] = commandFor(step);
  console.log(`\n=== ${step.id} ===`);
  const started = Date.now();
  const env = step.id === 'vitest' ? { ...process.env, ...optInRun?.env } : process.env;
  const result = spawnSync(cmd, cmdArgs, { cwd: repoRoot, stdio: 'inherit', env });
  const ok = result.status === 0;
  timings.push({ id: step.id, seconds: (Date.now() - started) / 1000, ok });
  if (!ok) failed = true;
}

console.log('\ntest:affected  times');
for (const t of timings) console.log(`  ${t.id.padEnd(26)} ${t.seconds.toFixed(1).padStart(7)} s  ${t.ok ? 'ok' : 'FAILED'}`);
console.log(`  ${'total'.padEnd(26)} ${timings.reduce((s, t) => s + t.seconds, 0).toFixed(1).padStart(7)} s`);
const optInLine = optInRun?.line();
if (optInLine) console.log(`  ${optInLine}`);
optInRun?.close();
process.exit(failed ? 1 : 0);
