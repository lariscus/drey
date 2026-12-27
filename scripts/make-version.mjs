/**
 * Makes a version of the owner's own of Drey, which Drey then offers under *My versions* (ADR-0165):
 *
 *   node scripts/make-version.mjs [--commit <commit>] [--title <text>] [--ticket <T-0000>] [--changes <sentence>]
 *                                 [--with <part.json>]... [--folder <folder>] [--home <folder>] [--keep]
 *
 * It takes a clean copy of the committed code, HEAD by default, builds and packs it there, starts the packed program once
 * (`verify-pack.mjs`), puts the installer into the folder of versions and writes the receipt last. Nothing of it needs
 * the network, and the checkout is only read.
 *
 * `--with` takes in what another command made, such as Crew's: a `VersionPart` of `shared/own-versions` as JSON, with
 * its file beside it, and with `checks` when it has any to add. Both are then one version. `--folder` is the folder chosen in Settings; without it, `versions`
 * beside the main checkout. `--home` stands for `~/.drey-engine`. `--keep` leaves the copy there to look at.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { parse as parseYaml } from 'yaml';
import { nextNumber } from '../shared/own-versions/receipt.ts';
import { makeCleanCopy, removeCopy, setVersion } from './own-versions/clean-copy.mjs';
import { VersionStore } from './own-versions/version-store.mjs';

const repoRoot = path.resolve(import.meta.dirname, '..');
const git = (...args) => execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' }).trim();

/** A port nobody listens on: whatever reaches for the network fails, and says so. */
const NOWHERE = 'http://127.0.0.1:9';

/** The environment of the build: this Node first, no network, and nothing of the shell that belongs to another Drey. */
export function buildEnvironment(env, node = process.execPath) {
  const kept = Object.entries(env).filter(([name]) => !/^(DREY_|ELECTRON_|npm_|NODE_OPTIONS$|(https?|all|no)_proxy$|path$)/i.test(name));
  const searched = Object.entries(env).find(([name]) => name.toLowerCase() === 'path')?.[1] ?? '';
  return { ...Object.fromEntries(kept), PATH: `${path.dirname(node)}${path.delimiter}${searched}`, HTTP_PROXY: NOWHERE, HTTPS_PROXY: NOWHERE, NO_PROXY: 'localhost,127.0.0.1', npm_config_offline: 'true', CSC_IDENTITY_AUTO_DISCOVERY: 'false' };
}

/** Runs one step in the copy and answers how many seconds it took. */
function step(name, copy, args) {
  console.log(`\n== ${name}`);
  const began = Date.now();
  const { status, error } = spawnSync(process.execPath, args, { cwd: copy, stdio: 'inherit', env: buildEnvironment(process.env) });
  if (status !== 0) throw new Error(`${name}: failed${error ? ` (${error.message})` : ''}`);
  const seconds = Math.round((Date.now() - began) / 1000);
  console.log(`== ${name}: ${seconds} s`);
}

const npm = () => path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');

function buildInstaller(copy, version) {
  step('build', copy, [npm(), 'run', 'build']);
  step('dev kit', copy, ['scripts/build-dev-kit.mjs']);
  step('installer', copy, ['node_modules/electron-builder/cli.js', '--win', 'nsis', '--publish', 'never', '-c.electronDist=node_modules/electron/dist']);
  step('start the packed program once', copy, ['scripts/verify-pack.mjs', '--exe', 'release/win-unpacked/drey.exe']);
  const installer = path.join(copy, 'release', `drey-${version}-setup.exe`);
  if (!existsSync(installer)) throw new Error(`${installer} was not built`);
  const { vendor } = parseYaml(readFileSync(path.join(copy, 'release', 'latest.yml'), 'utf8'));
  return { installer, sdk: vendor.sdk, service: vendor.service };
}

async function makeVersion({ commit, store, title, ticket, changes, others, keep }) {
  const { version: line } = JSON.parse(git('show', `${commit}:package.json`));
  const version = nextNumber('drey', { version: line, released: git('tag', '--list', `v${line}`) !== '' }, store.receipts());
  console.log(`Drey ${version} from ${commit}`);
  const copy = makeCleanCopy(repoRoot, commit);
  try {
    setVersion(copy, version);
    const { installer, sdk, service } = buildInstaller(copy, version);
    const parts = [{ id: 'drey', kind: 'program', name: 'Drey', version, ...(await store.takeIn(installer)), commit, changes, sdk, service }];
    for (const file of others) parts.push(await store.takePart(file));
    const checks = ['Built from a clean copy of the commit, without the network', 'The packed program started once and passed verify:pack'];
    return store.writeReceipt({ title, ticket, parts, checks });
  } finally {
    if (keep) console.log(`the copy stays in ${copy}`);
    else removeCopy(copy);
  }
}

const OPTIONS = {
  commit: { type: 'string', default: 'HEAD' },
  title: { type: 'string' },
  ticket: { type: 'string' },
  changes: { type: 'string' },
  with: { type: 'string', multiple: true, default: [] },
  folder: { type: 'string' },
  home: { type: 'string' },
  keep: { type: 'boolean', default: false },
};

async function main() {
  if (process.platform !== 'win32') throw new Error('own versions are made and installed on Windows');
  const { values } = parseArgs({ options: OPTIONS });
  const commit = git('rev-parse', '--verify', `${values.commit}^{commit}`);
  if (values.commit === 'HEAD' && git('status', '--porcelain') !== '') console.log('Changes that are not committed are not in this version.');
  const folder = path.resolve(values.folder ?? path.join(git('rev-parse', '--path-format=absolute', '--git-common-dir'), '..', '..', 'versions'));
  const store = new VersionStore({ folder, ...(values.home === undefined ? {} : { home: path.resolve(values.home) }) });
  const subject = git('log', '-1', '--format=%s', commit);
  const order = { commit, store, title: values.title ?? subject, ticket: values.ticket ?? null, changes: values.changes ?? '', others: values.with.map((file) => path.resolve(file)), keep: values.keep };
  const receipt = await store.alone(() => makeVersion(order));
  console.log(`\nmade: ${folder}\nreceipt: ${receipt}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await main().catch((error) => {
    console.error(`make-version: ${error.message}`);
    process.exitCode = 1;
  });
}
