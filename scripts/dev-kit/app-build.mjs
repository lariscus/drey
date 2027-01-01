/** Builds the Drey of a kit from a copy of the sources: the folders `electron .` needs, and nothing of this machine. */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { copyRuntimeModules } from './runtime-modules.mjs';

const NG = 'node_modules/@angular/cli/bin/ng.js';

/** The steps of `npm run build` without Crew's page; draw.io's web app (63 MB) stays out, its plugin says so itself, and so do the readers of Go and C# (the kit lies inside the installer, which has them). */
const STEPS = [
  ['scripts/sync-manual.mjs'],
  [NG, 'build'],
  ['node_modules/typescript/bin/tsc', '-p', 'electron/tsconfig.json'],
  ['scripts/bundle-preload.mjs'],
  ['scripts/bundle-service.mjs'],
  ['scripts/bundle-code-facts.mjs'],
  ['scripts/bundle-pdf-program.mjs'],
  ['scripts/bundle-office-program.mjs'],
  ['scripts/build-plugins.mjs'],
  [NG, 'build', 'service-window', '--configuration', 'production'],
];

/** What the About page shows. `stamp-build.mjs` would write the folder and the branch of this checkout. */
export function buildInfo({ buildNumber, commit, committedAt }) {
  return { buildNumber, commit, branch: 'dev-kit', checkoutPath: 'dev-kit', builtAt: committedAt };
}

/** Builds in `stage` and copies the result into `into`. */
export function buildApp(stage, into, info, gitDir) {
  writeFileSync(path.join(stage, 'src', 'assets', 'build-info.json'), `${JSON.stringify(buildInfo(info), null, 2)}\n`);
  for (const args of STEPS) runStep(stage, args, gitDir);
  copyApp(stage, into);
  return copyRuntimeModules(stage, into);
}

function runStep(stage, args, gitDir) {
  // The manual's date is the one of its last commit; the copy has no history of its own.
  const env = { ...process.env, GIT_DIR: gitDir, GIT_OPTIONAL_LOCKS: '0', DREY_BUILD_WITHOUT_DRAWIO: '1', DREY_BUILD_WITHOUT_CODE_READERS: '1', NG_CLI_ANALYTICS: 'false', CI: '1' };
  delete env['DREY_BUILD_SAMPLE_PLUGINS'];
  const run = spawnSync(process.execPath, args, { cwd: stage, env, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (run.status !== 0) throw new Error(`building Drey for the kit failed at \`node ${args.join(' ')}\`:\n${`${run.stdout}${run.stderr}`.slice(-4000)}`);
}

function copyApp(stage, into) {
  mkdirSync(into, { recursive: true });
  const drawio = path.join(stage, 'dist-electron', 'plugins', 'drawio', 'webapp'); // comes from a cache of the machine when it has one
  const kept = (file) => !file.endsWith('.map') && file !== drawio;
  for (const folder of ['dist', 'dist-electron']) cpSync(path.join(stage, folder), path.join(into, folder), { recursive: true, filter: kept });
  for (const icon of ['icon.ico', 'icon.png']) cpSync(path.join(stage, 'build', icon), path.join(into, 'build', icon));
  cpSync(path.join(stage, 'LICENSE'), path.join(into, 'LICENSE'));
  cpSync(path.join(stage, 'THIRD-PARTY-NOTICES.md'), path.join(into, 'THIRD-PARTY-NOTICES.md'));
  writeFileSync(path.join(into, 'package.json'), `${JSON.stringify(runtimeManifest(JSON.parse(readFileSync(path.join(stage, 'package.json'), 'utf8'))), null, 2)}\n`);
}

/** Drey's `package.json` without what only a checkout can run. */
export function runtimeManifest({ name, version, description, author, license, main }) {
  return { name, version, description, author, license, main };
}
