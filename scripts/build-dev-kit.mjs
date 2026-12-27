/**
 * `npm run build:dev-kit`: writes the dev kit into `dist-dev-kit/`, as a folder and as a `.tgz`: what a plugin in another
 * repository is written, built and tested with. Built from the checkout as it lies there, without Crew and without the
 * network. What is in it: `scripts/dev-kit/kit-readme.md`.
 *
 *   node scripts/build-dev-kit.mjs [--out <folder>]
 */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { packFolders } from './build-packages.mjs';
import { buildApp } from './dev-kit/app-build.mjs';
import { writeE2ePackage } from './dev-kit/e2e-package.mjs';
import { exampleManifest, installedIn } from './dev-kit/example-manifest.mjs';
import { writeDocs } from './dev-kit/kit-docs.mjs';
import { commitOf, filesBelow, storedFormats, writeManifest } from './dev-kit/manifest.mjs';
import { privateProblems } from './dev-kit/private-check.mjs';
import { writeStarter } from './dev-kit/starter-files.mjs';
import { copySources, removeCopy } from './dev-kit/source-copy.mjs';
import { tarOf } from './dev-kit/tar-write.mjs';
import { writeToolsPackage, writeUseDrey } from './dev-kit/tools-package.mjs';
import { openKit } from './dev-kit/use-drey/kit.mjs';
import { writePackages } from './packages/build.mjs';
import { PACKAGES } from './packages/layout.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = (file) => JSON.parse(readFileSync(path.join(repoRoot, file), 'utf8'));

/** The packages as npm archives. They are written beside the kit and only the archives go in. */
async function addPackages(work, kit, root) {
  const folder = path.join(work, 'packages');
  const { manifests } = writePackages(repoRoot, folder);
  const e2e = writeE2ePackage(repoRoot, path.join(folder, 'e2e'), root);
  const tools = await writeToolsPackage(repoRoot, path.join(folder, 'plugin-tools'), root);
  for (const dir of ['e2e', 'plugin-tools']) cpSync(path.join(repoRoot, 'LICENSE'), path.join(folder, dir, 'LICENSE'));
  mkdirSync(path.join(kit, 'packages'), { recursive: true });
  for (const archive of packFolders(folder, [...PACKAGES.map(({ dir }) => dir), 'e2e', 'plugin-tools'])) cpSync(path.join(folder, archive), path.join(kit, 'packages', archive));
  return [...manifests, e2e, tools];
}

function addApp(work, kit, about) {
  const sources = path.join(work, 'sources');
  const gitDir = spawnSync('git', ['rev-parse', '--absolute-git-dir'], { cwd: repoRoot, encoding: 'utf8' }).stdout.trim();
  try {
    copySources(repoRoot, sources);
    buildApp(sources, path.join(kit, 'app'), { ...about, commit: about.commit.slice(0, 9) + (about.uncommitted ? '+' : '') }, gitDir);
  } finally {
    removeCopy(sources);
  }
}

async function addTexts(kit, packages) {
  await writeUseDrey(repoRoot, kit);
  writeDocs(repoRoot, path.join(kit, 'docs'));
  writeFileSync(path.join(kit, 'README.md'), readFileSync(path.join(repoRoot, 'scripts/dev-kit/kit-readme.md'), 'utf8').replaceAll('\r\n', '\n'));
  cpSync(path.join(repoRoot, 'LICENSE'), path.join(kit, 'LICENSE'));
  cpSync(path.join(repoRoot, 'scripts/dev-kit/sample'), path.join(kit, 'example'), { recursive: true });
  const example = exampleManifest(readJson('scripts/dev-kit/sample/package.json'), packages, installedIn(repoRoot));
  writeFileSync(path.join(kit, 'example', 'package.json'), `${JSON.stringify(example, null, 2)}\n`);
  writeStarter(repoRoot, path.join(kit, 'starter'), example);
}

/** The folders of this machine that could have got into a file: the checkouts, where they lie, the work folder, the home. */
function machineFolders(work) {
  const installed = path.dirname(realpathSync(path.join(repoRoot, 'node_modules')));
  const folders = [realpathSync(repoRoot), installed, path.dirname(realpathSync(repoRoot)), path.dirname(installed), work, realpathSync(work), os.homedir()];
  return [...new Set(folders)].filter((folder) => path.dirname(folder) !== folder);
}

/** Builds the kit into `<out>/<name>/` and `<out>/<name>.tgz` and returns what it is. */
export async function buildDevKit(out) {
  const root = readJson('package.json');
  const platform = `${process.platform}-${process.arch}`;
  const name = `drey-dev-kit-${root.version}-${platform}`;
  const kit = path.join(out, name);
  const work = mkdtempSync(path.join(os.tmpdir(), 'drey-kit-'));
  const about = commitOf(repoRoot);
  for (const old of [kit, `${kit}.tgz`]) rmSync(old, { recursive: true, force: true });
  try {
    const packages = await addPackages(work, kit, root);
    const sdk = packages.find(({ name }) => name === '@drey/plugin-sdk').version.replace(/\.0$/, '');
    addApp(work, kit, about);
    await addTexts(kit, packages);
    const problems = privateProblems(kit, filesBelow(kit), machineFolders(work));
    if (problems.length > 0) throw new Error(`this kit must not leave the machine:\n  ${problems.slice(0, 20).join('\n  ')}`);
    const { commit, uncommitted } = about;
    writeManifest(kit, { drey: root.version, sdk, formats: storedFormats(repoRoot), commit, ...(uncommitted ? { uncommitted } : {}), platform, electron: readJson('node_modules/electron/package.json').version });
  } catch (error) {
    rmSync(kit, { recursive: true, force: true }); // half a kit is none
    throw error;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  const archive = gzipSync(tarOf(filesBelow(kit).map((file) => ({ name: `drey-dev-kit/${file}`, data: readFileSync(path.join(kit, file)) }))), { level: 9 });
  writeFileSync(`${kit}.tgz`, archive);
  return { kit, archive: `${kit}.tgz`, bytes: archive.length, pin: openKit(`${kit}.tgz`).pin };
}

async function main(args) {
  const at = args.indexOf('--out');
  const started = Date.now();
  const { kit, archive, bytes, pin } = await buildDevKit(at < 0 ? path.join(repoRoot, 'dist-dev-kit') : path.resolve(args[at + 1]));
  console.log(`dev kit built in ${Math.round((Date.now() - started) / 1000)} s: ${filesBelow(kit).length} files, archive ${(bytes / 1e6).toFixed(1)} MB\n  ${archive}\n  ${pin}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
