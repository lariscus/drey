/**
 * req-1012: one self-contained build of one commit, `builds/<sha>/` of the live home — the same layout as
 * a checkout that ran `npm run build` (`package.json`, `dist-electron/`, `dist/`, `build/`), plus a `node_modules/`
 * of its own (the production closure `npm ls --omit=dev` names, and Electron), plus its launcher (`scripts/live*`).
 * It runs as `electron.exe <slot>`, exactly like `npm run app`, and shares nothing with a checkout afterwards.
 *
 * Made without the network and without the release gate: a detached `git worktree` at the commit (removed again),
 * the source checkout's `node_modules` and `.tools` joined in (refused when the commit's lockfile differs from the
 * one installed there), the draw.io web app joined in when the checkout holds the version the commit pins (else the
 * plugin is built without its editor, said in the log), `npm run build`, then the outputs copied into the slot.
 */
import { spawn } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const lf = (text) => text.replace(/\r\n/g, '\n');

function run(file, args, { cwd, env, log }) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { cwd, env, windowsHide: true });
    child.stdout.on('data', (chunk) => log(String(chunk).trimEnd()));
    child.stderr.on('data', (chunk) => log(String(chunk).trimEnd()));
    child.once('error', reject);
    child.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${path.basename(file)} ${args.join(' ')} ended with code ${code}`))));
  });
}

/**
 * A command's stdout. Its stderr is drained too: `npm ls` reports every extraneous or invalid package there, and an
 * unread pipe fills and stalls the child for good (the first probe build hung 10 minutes in it).
 */
export function capture(file, args, { cwd, env }) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    child.stderr.resume();
    child.once('error', reject);
    child.once('exit', () => resolve(out));
  });
}

function junction(target, at) {
  mkdirSync(path.dirname(at), { recursive: true });
  symlinkSync(realpathSync(target), at, 'junction');
}

const JOINED = ['node_modules', '.tools', path.join('plugins', 'drawio', 'vendor', 'webapp')];

/** Takes the joined folders out of the work tree first, so no removal below can ever reach the source checkout's. */
function unjoin(work) {
  for (const rel of JOINED) {
    const at = path.join(work, rel);
    try {
      if (lstatSync(at).isSymbolicLink()) {
        unlinkSync(at);
      }
    } catch {
      // not there
    }
  }
}

/** The tools of the source checkout: its Node and npm (`.tools/node`, CLAUDE.md "Toolchain"). */
function toolsOf(source) {
  const dir = path.join(source, '.tools', 'node');
  const node = path.join(dir, process.platform === 'win32' ? 'node.exe' : 'node');
  return { node: existsSync(node) ? node : process.execPath, npm: path.join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js'), dir };
}

async function prepareWorktree({ git, source, sha, work, force, log }) {
  const lock = await git(['show', `${sha}:package-lock.json`]);
  if (lf(lock) !== lf(readFileSync(path.join(source, 'package-lock.json'), 'utf8')) && !force) {
    throw new Error(`the lockfile of ${sha} differs from the one installed in ${source}: run npm ci in a checkout at ${sha} and build from there, or pass --force`);
  }
  rmSync(work, { recursive: true, force: true });
  await git(['worktree', 'prune']);
  await git(['worktree', 'add', '--detach', work, sha]);
  junction(path.join(source, 'node_modules'), path.join(work, 'node_modules'));
  junction(path.join(source, '.tools'), path.join(work, '.tools'));
  const pin = JSON.parse(readFileSync(path.join(work, 'plugins', 'drawio', 'drawio-version.json'), 'utf8')).version;
  const webapp = path.join(source, 'plugins', 'drawio', 'vendor', 'webapp');
  const stamp = path.join(webapp, '.version');
  if (existsSync(stamp) && readFileSync(stamp, 'utf8').trim() === pin) {
    junction(webapp, path.join(work, 'plugins', 'drawio', 'vendor', 'webapp'));
    return {};
  }
  log(`the draw.io web app ${pin} is not in ${source}: the diagrams plugin is built without its editor`);
  return { DREY_BUILD_WITHOUT_DRAWIO: '1' };
}

/** The production packages of the build, relative to its `node_modules`, outer ones first; workspace links left out. */
async function productionPackages({ tools, work, env }) {
  const listed = await capture(tools.node, [tools.npm, 'ls', '--omit=dev', '--all', '--parseable'], { cwd: work, env });
  const modules = path.join(work, 'node_modules');
  const rels = listed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.toLowerCase().startsWith(`${modules.toLowerCase()}${path.sep}`))
    .map((line) => path.relative(modules, line));
  return [...new Set([...rels, 'electron'])].sort();
}

export function copyModules({ source, rels, into }) {
  const real = realpathSync(path.join(source, 'node_modules'));
  const copied = [];
  for (const rel of rels) {
    if (copied.some((outer) => rel.startsWith(`${outer}${path.sep}`))) {
      continue;
    }
    const from = path.join(real, rel);
    if (!existsSync(from) || !realpathSync(from).toLowerCase().startsWith(real.toLowerCase())) {
      continue;
    }
    cpSync(from, path.join(into, 'node_modules', rel), { recursive: true, dereference: true, filter: (file) => !file.includes(`${path.sep}.bin`) });
    copied.push(rel);
  }
  return copied.length;
}

/**
 * The runtime packages a slot lacks: each of the app's `dependencies` and Electron must sit in its own
 * `node_modules`, or the slot would start only while some checkout lends them. Empty when it is whole.
 */
export function missingPackages(slotDir) {
  const manifest = JSON.parse(readFileSync(path.join(slotDir, 'package.json'), 'utf8'));
  const names = [...Object.keys(manifest.dependencies ?? {}), 'electron'];
  const missing = names.filter((name) => !existsSync(path.join(slotDir, 'node_modules', ...name.split('/'), 'package.json')));
  const exe = path.join(slotDir, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
  return missing.includes('electron') || existsSync(exe) ? missing : [...missing, 'electron (its binary)'];
}

function copyOutputs(work, into) {
  const keep = (file) => !file.endsWith('.map');
  cpSync(path.join(work, 'package.json'), path.join(into, 'package.json'));
  cpSync(path.join(work, 'dist-electron'), path.join(into, 'dist-electron'), { recursive: true, dereference: true, filter: keep });
  cpSync(path.join(work, 'dist'), path.join(into, 'dist'), { recursive: true, dereference: true, filter: keep });
  cpSync(path.join(work, 'build'), path.join(into, 'build'), { recursive: true, filter: (file) => !file.includes(`${path.sep}dk${path.sep}`) });
  const launcher = existsSync(path.join(work, 'scripts', 'live')) ? path.join(work, 'scripts') : path.dirname(HERE);
  cpSync(path.join(launcher, 'live.mjs'), path.join(into, 'scripts', 'live.mjs'));
  cpSync(path.join(launcher, 'live'), path.join(into, 'scripts', 'live'), { recursive: true, filter: (file) => !/\.spec(-support)?\.mjs$/.test(file) });
}

/** The Drey Service stamp of the slot (`fleetBuildStamp`, `build-stamp.ts`): equal stamps mean the same service code. */
async function serviceStampOf(slot) {
  const engine = path.join(slot, 'dist-electron', 'packages', 'tickets-engine', 'src');
  const { fleetBuildStamp } = createRequire(import.meta.url)(path.join(engine, 'fleet', 'runner', 'build-stamp.js'));
  return fleetBuildStamp(path.join(engine, 'service', 'service-main.js'));
}

/**
 * Builds the slot of `sha` into `home` from the `source` checkout; resolves with its manifest. `git` runs on the
 * source repository. An existing slot is left as it is.
 */
export async function buildSlot({ home, source, git, sha, force = false, log = () => undefined }) {
  const short = (await git(['rev-parse', '--short=9', `${sha}^{commit}`])).trim();
  if (home.slotExists(short)) {
    log(`the build ${short} exists`);
    return home.manifest(short);
  }
  const started = Date.now();
  const work = path.join(home.root, 'work', short);
  const tmp = path.join(home.root, 'builds', `.tmp-${short}`);
  const tools = toolsOf(source);
  try {
    const extra = await prepareWorktree({ git, source, sha: short, work, force, log });
    const env = { ...process.env, ...extra, PATH: `${tools.dir}${path.delimiter}${process.env.PATH ?? ''}` };
    log(`building ${short} in ${work}`);
    await run(tools.node, [tools.npm, 'run', 'build'], { cwd: work, env, log });
    rmSync(tmp, { recursive: true, force: true });
    copyOutputs(work, tmp);
    const packages = copyModules({ source, rels: await productionPackages({ tools, work, env }), into: tmp });
    const missing = missingPackages(tmp);
    if (missing.length > 0) {
      throw new Error(`the build lacks runtime packages (${missing.join(', ')}): is ${source} installed with npm ci?`);
    }
    const manifest = { sha: short, builtAt: new Date().toISOString(), serviceStamp: await serviceStampOf(tmp), packages, seconds: Math.round((Date.now() - started) / 1000) };
    writeFileSync(path.join(tmp, 'slot.json'), `${JSON.stringify(manifest, null, 2)}\n`);
    renameSync(tmp, home.slotDir(short));
    log(`the build ${short} is ready in ${manifest.seconds} s`);
    return manifest;
  } finally {
    rmSync(tmp, { recursive: true, force: true });
    unjoin(work);
    await git(['worktree', 'remove', '--force', work]).catch(() => undefined);
    rmSync(work, { recursive: true, force: true });
  }
}
