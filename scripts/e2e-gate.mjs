#!/usr/bin/env node
/**
 * `npm run e2e:gate [-- <base-ref>] [--dry] [--whole] [--committed] [--json <file>] [--changed <a,b>] [-- <spec filters>]`
 * -- the Playwright e2e run of a change, scoped to the blocks it reaches (milestone 331; req-997).
 *
 * It lists the changed files since the base (the merge-base with `main`, then
 * `origin/main`; an argument overrides; with `--committed` only `<base>..HEAD`, else
 * also the working tree and untracked files) and selects with `e2e-scope.mjs`: the blocks the paths reach, the
 * spec files of those blocks in `e2e-blocks.mjs`, the specs a changed e2e file reaches through its importers,
 * and the core specs for a path that reaches every block (or that no rule names). Such a run is always scoped.
 * `--whole` (`--force`, the old name) is for the release only: it runs the whole suite. The gate prints the
 * reason, the blocks and how many spec files and tests of how many it runs; `--dry` stops there. Then it builds
 * with the sample plugins (`DREY_BUILD_SAMPLE_PLUGINS=1`, no `licenses:generate`), runs Playwright -- a scoped
 * run gets the files as anchored path filters on the command line -- and compares the JSON report with
 * `e2e/baseline.json` (`e2e-baseline.mjs`, `--partial` for a scoped run). THAT verdict is the exit code; a
 * failing build step exits at once. A scoped green is reported as SCOPED, never as a whole run.
 * `--json <file>` writes the selection and the result (`land-block.mjs e2e` reads it). `--changed <a,b>` replaces
 * the git diff by the paths given, to see what a change would select (with `--dry`). `--whole` with spec filters is
 * refused (exit 2): a whole run takes no filter, and the filters alone make a scoped run.
 * After the build, Playwright waits for its place in the machine-wide test queue (`test-queue.mjs`): heavy on the
 * config's workers, scoped or whole, so no other session's suite runs beside it; the wait is reported apart.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { E2E_BLOCKS } from './e2e-blocks.mjs';
import { isPlaywrightSpec } from './e2e-scope-rules.mjs';
import { fileFilter, selectE2eScope } from './e2e-scope.mjs';
import { buildImportGraph, readAliases, resolveSpecifier, SOURCE_ROOTS, specifiersOf } from './test-affected-graph.mjs';
import { kindOfE2e } from './test-queue-core.mjs';
import { enterTestQueue } from './test-queue.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const secs = (started) => `${((Date.now() - started) / 1000).toFixed(1)} s`;

function parseCli(argv) {
  const dash = argv.indexOf('--');
  const own = dash < 0 ? argv : argv.slice(0, dash);
  const valueOf = (flag) => (own.includes(flag) ? own[own.indexOf(flag) + 1] : null);
  const valueAt = new Set(['--json', '--changed'].filter((flag) => own.includes(flag)).map((flag) => own.indexOf(flag) + 1));
  const rest = own.filter((_arg, i) => !valueAt.has(i));
  return {
    dry: rest.includes('--dry'),
    whole: rest.includes('--whole') || rest.includes('--force'),
    committed: rest.includes('--committed'),
    json: valueOf('--json'),
    changed: valueOf('--changed')?.split(',').filter(Boolean) ?? null,
    base: rest.find((a) => !a.startsWith('--')),
    extra: dash < 0 ? [] : argv.slice(dash + 1),
  };
}

function git(...gitArgs) {
  const r = spawnSync('git', gitArgs, { cwd: repoRoot, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout.trim() : null;
}

function resolveBase(explicit) {
  if (explicit) return explicit;
  for (const ref of ['main', 'origin/main']) {
    const mergeBase = git('merge-base', 'HEAD', ref);
    if (mergeBase) return mergeBase;
  }
  console.error('e2e:gate: no base ref found (main, origin/main); pass one');
  process.exit(2);
}

function changedFiles(base, committed) {
  const lines = (text) => (text ?? '').split('\n').filter(Boolean);
  if (committed) return lines(git('diff', '--name-only', '--no-renames', base, 'HEAD'));
  const changed = new Set(lines(git('diff', '--name-only', '--no-renames', base)));
  for (const file of lines(git('ls-files', '--others', '--exclude-standard'))) changed.add(file);
  return [...changed];
}

/** The import graph over the source roots and `e2e/`, the files the Playwright config loads, and a name search for non-TypeScript helpers. */
function graphContext() {
  const graph = buildImportGraph(repoRoot, [...SOURCE_ROOTS, 'e2e']);
  const fileSet = new Set(graph.files);
  const aliases = readAliases(repoRoot);
  const config = specifiersOf(readFileSync(path.join(repoRoot, 'playwright.config.ts'), 'utf8')).map((s) => resolveSpecifier(s, 'playwright.config.ts', fileSet, aliases));
  const configRoots = [...config.filter(Boolean), 'e2e/global-setup.ts', 'e2e/global-teardown.ts'];
  const e2eTs = graph.files.filter((f) => f.startsWith('e2e/') && f.endsWith('.ts'));
  const mentionsOf = (file) => e2eTs.filter((f) => readFileSync(path.join(repoRoot, f), 'utf8').includes(path.posix.basename(file)));
  return { importersOf: graph.importersOf, mentionsOf, configRoots, specFiles: graph.files.filter(isPlaywrightSpec) };
}

/** Tests per spec file from `playwright test --list` (it loads every spec; some refuse to load before the build), or null. */
function listTests() {
  const r = spawnSync(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', '--list', '--reporter=json'], { cwd: repoRoot, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  try {
    const report = JSON.parse(r.stdout);
    if (r.status !== 0 || !report.suites?.length) return null;
    const perFile = new Map();
    const walk = (suite, file) => {
      for (const spec of suite.specs ?? []) perFile.set(file, (perFile.get(file) ?? 0) + spec.tests.length);
      for (const child of suite.suites ?? []) walk(child, file);
    };
    for (const suite of report.suites) walk(suite, `e2e/${suite.file.replaceAll('\\', '/')}`);
    return perFile;
  } catch {
    return null;
  }
}

function testCounts(selection, perFile) {
  if (!perFile) return { tests: null, totalTests: null };
  const sum = (files) => files.reduce((n, f) => n + (perFile.get(f) ?? 0), 0);
  return { tests: sum(selection.specs), totalTests: sum([...perFile.keys()]) };
}

function printSelection(base, changed, selection, totalFiles, counts) {
  const tests = counts.tests === null ? 'tests not counted (the list needs the build)' : `${counts.tests} of ${counts.totalTests} tests`;
  console.log(`e2e:gate  base ${/^[0-9a-f]{40}$/.test(base) ? base.slice(0, 10) : base}  ${changed.length} changed file(s)`);
  console.log(`e2e:gate  ${selection.reason}`);
  console.log(`e2e:gate  blocks: ${selection.whole ? 'all (whole suite, the release run)' : selection.blocks.join(', ') || '(none)'}`);
  for (const e of selection.effects.slice(0, 20)) console.log(`  ${e.file}  -> ${e.effect}${e.blocks?.length ? ` ${e.blocks.join(', ')}` : ''}${e.specs?.length ? ` +${e.specs.length} spec(s)` : ''}`);
  if (selection.effects.length > 20) console.log(`  … and ${selection.effects.length - 20} more`);
  if (selection.notNeeded) return;
  console.log(`e2e:gate  runs ${selection.whole ? 'the WHOLE suite (release only)' : 'a SCOPED run'}: ${selection.specs.length} of ${totalFiles} spec files, ${tests}`);
  if (!selection.whole) for (const spec of selection.specs) console.log(`  ${spec}`);
}

function writeResult(file, data) {
  if (!file) return;
  mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

function build(env, times) {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const steps = [
    ['stamp', process.execPath, ['scripts/stamp-build.mjs']],
    ['manual', process.execPath, ['scripts/sync-manual.mjs']],
    ...['build:renderer', 'build:electron', 'build:plugins', 'build:service-window'].map((s) => [s, npm, ['run', s]]),
  ];
  for (const [name, cmd, cmdArgs] of steps) {
    const started = Date.now();
    const r = spawnSync(cmd, cmdArgs, { cwd: repoRoot, env, stdio: 'inherit', shell: cmd === npm });
    times.push(`${name} ${secs(started)}`);
    if (r.status !== 0) return { failed: name, exit: r.status ?? 1 };
  }
  return null;
}

function runPlaywright(selection, env, times) {
  const filters = selection.whole ? [] : selection.specs.map(fileFilter);
  try {
    unlinkSync(path.join(repoRoot, 'test-results', 'e2e-report.json'));
  } catch {
    // no earlier report
  }
  const started = Date.now();
  const r = spawnSync(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', ...filters], { cwd: repoRoot, env, stdio: 'inherit' });
  times.push(`playwright ${secs(started)}`);
  return r.status ?? 1;
}

function compareBaseline(whole, times) {
  const started = Date.now();
  const args = ['scripts/e2e-baseline.mjs', 'test-results/e2e-report.json', ...(whole ? [] : ['--partial'])];
  const r = spawnSync(process.execPath, args, { cwd: repoRoot, encoding: 'utf8' });
  const text = `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
  console.log(text);
  times.push(`baseline ${secs(started)}`);
  return { exit: r.status ?? 1, text };
}

async function main() {
  const cli = parseCli(process.argv.slice(2));
  if (cli.whole && cli.extra.length) {
    console.error(`e2e:gate: --whole is the release run of the whole suite and takes no spec filter (got: ${cli.extra.join(' ')}); drop --whole to run the filtered specs, or drop the filter`);
    return { exit: 2, result: null, json: null };
  }
  const base = resolveBase(cli.base);
  const changed = cli.changed ?? changedFiles(base, cli.committed);
  const ctx = graphContext();
  const selection = selectE2eScope({ changed, table: E2E_BLOCKS, whole: cli.whole, extra: cli.extra, ...ctx });
  const totalFiles = ctx.specFiles.length;
  let counts = testCounts(selection, selection.notNeeded ? null : listTests());
  printSelection(base, changed, selection, totalFiles, counts);
  const record = { head: git('rev-parse', '--short', 'HEAD'), base, date: new Date().toISOString(), whole: selection.whole, notNeeded: selection.notNeeded, reason: selection.reason, blocks: selection.blocks, files: selection.specs, totalFiles, ...counts };
  if (selection.notNeeded) console.log('e2e:gate  not needed (nothing the app runs changed)');
  if (selection.notNeeded || cli.dry) return { exit: 0, result: { ...record, ran: false }, json: cli.json };
  const env = { ...process.env, DREY_BUILD_SAMPLE_PLUGINS: '1' };
  const times = [];
  const failed = build(env, times);
  if (failed) {
    console.log(`e2e:gate  ${failed.failed} failed (exit ${failed.exit}); ${times.join(', ')}`);
    return { exit: failed.exit, result: { ...record, ran: false, buildFailed: failed.failed, times }, json: cli.json };
  }
  if (counts.tests === null) counts = testCounts(selection, listTests());
  const lease = await enterTestQueue(`e2e ${selection.whole ? 'whole' : 'scoped'} ${record.head ?? ''}`.trim(), kindOfE2e([], process.env));
  const waitedSeconds = lease === null ? 0 : Number((lease.waitedMs / 1000).toFixed(1));
  times.push(`queue waited ${waitedSeconds} s`);
  if (process.env.DREY_TEST_QUEUE_HELD) env.DREY_TEST_QUEUE_HELD = process.env.DREY_TEST_QUEUE_HELD;
  const playwrightExit = runPlaywright(selection, env, times);
  const baseline = compareBaseline(selection.whole, times);
  const scope = selection.whole ? 'WHOLE suite (the release run)' : `${selection.reason.replace(/^scoped/, 'SCOPED')}; not a whole run`;
  console.log(`e2e:gate  ${baseline.exit === 0 ? 'green' : 'RED'}, ${scope} (baseline verdict exit ${baseline.exit}, Playwright exit ${playwrightExit}); ${times.join(', ')}`);
  const result = { ...record, ...counts, ran: true, waitedSeconds, playwrightExit, baselineExit: baseline.exit, baselineText: baseline.text, verdictRed: baseline.exit !== 0, times };
  return { exit: baseline.exit, result, json: cli.json };
}

const { exit, result, json } = await main();
writeResult(json, result);
process.exit(exit);
