/**
 * `npm run check:dev-kit [-- <kit folder>]`: builds a dev kit, or takes the one given, and proves in a temporary folder
 * outside the repository that its example and a new plugin can be type checked, linted, tested, built and played with it. Each Playwright
 * run is one spec on one worker and waits for its place in the machine-wide test queue. Exit code 1 when a step fails.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDevKit } from './build-dev-kit.mjs';
import { makeProject } from './dev-kit/outside-project.mjs';
import { kindOfE2e } from './test-queue-core.mjs';
import { enterTestQueue } from './test-queue.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PLAY = ['test', '--workers=1', '--reporter=list'];

const STEPS = [
  ['use:drey takes the archive', 'tools/use-drey.mjs', (kit) => [`${kit}.tgz`, '--take']],
  ['use:drey finds it again by the one line', 'tools/use-drey.mjs', () => []],
  ['the main side type checks', 'typescript/bin/tsc', () => ['-p', 'plugin/main']],
  ['the window side and its specs type check', 'typescript/bin/tsc', () => ['-p', 'plugin']],
  ['the e2e spec type checks', 'typescript/bin/tsc', () => ['-p', 'e2e']],
  ['the lint rules run', 'eslint/bin/eslint.js', () => ['plugin']],
  ['the unit specs run with the fake hosts', 'vitest/vitest.mjs', () => ['run', '--reporter=dot']],
  ['the plugin builds', 'node_modules/@drey/plugin-tools/build-plugin.mjs', () => ['plugin']],
  ['the plugin is packed for the installer', 'node_modules/@drey/plugin-tools/package-plugin.mjs', () => ['plugin']],
];

function report(name, run) {
  console.log(`${run.status === 0 ? 'ok  ' : 'FAIL'} ${name}`);
  if (run.status !== 0) console.log(`${run.stdout ?? ''}${run.stderr ?? ''}${run.error ?? ''}`);
  return run.status === 0;
}

async function main([given]) {
  const kit = given ? path.resolve(given) : (await buildDevKit(path.join(repoRoot, 'dist-dev-kit'))).kit;
  for (const starter of [false, true]) {
    console.log(starter ? 'a new plugin:' : 'the example:');
    if (!(await passes(kit, starter))) return 1;
  }
  return 0;
}

async function passes(kit, starter) {
  const project = makeProject(repoRoot, kit, { starter });
  try {
    const good = STEPS.map(([name, script, argsOf]) => report(name, project.run(script, argsOf(kit))));
    if (good.includes(false)) return false;
    await enterTestQueue('check:dev-kit', kindOfE2e(PLAY, process.env));
    return report("the kit's Drey plays the plugin", project.run('@playwright/test/cli.js', PLAY, { stdio: ['ignore', 'inherit', 'inherit'] }));
  } finally {
    project.remove();
  }
}

process.exitCode = await main(process.argv.slice(2));
