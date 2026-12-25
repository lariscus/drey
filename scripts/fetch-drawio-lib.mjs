/**
 * The pure halves of `fetch-drawio.mjs` (ADR-0064): where the draw.io web app the diagrams plugin embeds lives, whether
 * a checkout holds the pinned one, and what a build does about it before it builds the plugins. No network and no
 * writing of its own -- `fetch-drawio-lib.spec.mjs` runs all of it with a checkout made of a map and a fetch made of
 * a function; `fetch-drawio.mjs` downloads, and `build-plugins.mjs` asks (D-192).
 *
 * The download lives in ONE per-version cache outside every checkout (`drawioCacheDir`), so a fresh worktree copies
 * it from there and never reaches the network; only `npm run fetch:drawio` downloads, and only when the cache lacks
 * the pinned version.
 */
import { cpSync, existsSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const readText = (file) => readFileSync(file, 'utf8');

/** The web app under a repo root: the pin, the unpacked app and the `.version` stamp that names what it holds. */
export function webappPaths(repoRoot) {
  const plugin = path.join(repoRoot, 'plugins', 'drawio');
  const target = path.join(plugin, 'vendor', 'webapp');
  return { pin: path.join(plugin, 'drawio-version.json'), target, stamp: path.join(target, '.version') };
}

/** Environment variable that moves the shared cache (a spec, a CI runner, a second drive). */
export const CACHE_DIR_ENV = 'DREY_DRAWIO_CACHE';

/**
 * The machine-wide draw.io cache, one `<version>/` folder per release inside it: `%LOCALAPPDATA%\Drey\drawio` on
 * Windows (local, large and regenerable, so not Roaming), `~/Library/Caches/Drey/drawio` on macOS,
 * `$XDG_CACHE_HOME` or `~/.cache` `/drey/drawio` elsewhere. `DREY_DRAWIO_CACHE` overrides all of it.
 */
export function drawioCacheDir({ env = process.env, platform = process.platform, home = os.homedir() } = {}) {
  if (env[CACHE_DIR_ENV]) {
    return path.resolve(env[CACHE_DIR_ENV]);
  }
  if (platform === 'win32') {
    return path.join(env['LOCALAPPDATA'] || path.join(home, 'AppData', 'Local'), 'Drey', 'drawio');
  }
  if (platform === 'darwin') {
    return path.join(home, 'Library', 'Caches', 'Drey', 'drawio');
  }
  return path.join(env['XDG_CACHE_HOME'] || path.join(home, '.cache'), 'drey', 'drawio');
}

/** The folder (and its `.version` stamp) the cache keeps for one release. */
export function cachedWebappPaths(cacheDir, version) {
  const dir = path.join(cacheDir, version);
  return { dir, stamp: path.join(dir, '.version') };
}

/** True when the cache holds a complete copy of `version`: its stamp, written last, names it. */
export function cacheHolds(cacheDir, version, read = readText) {
  try {
    return read(cachedWebappPaths(cacheDir, version).stamp).trim() === version;
  } catch {
    return false;
  }
}

/** The draw.io release the pin names (`plugins/drawio/drawio-version.json`). */
export function pinnedWebappVersion(pinFile, read = readText) {
  return JSON.parse(read(pinFile)).version;
}

/**
 * True unless the web app's stamp names the pinned version: it was never fetched in this checkout, or the pin moved
 * on since it was. `read` is the file read, so a spec answers for a checkout without the folder.
 */
export function webappIsMissing(pinFile, stampFile, read = readText) {
  let stamped;
  try {
    stamped = read(stampFile).trim();
  } catch {
    // No stamp: nothing was fetched here.
    return true;
  }
  return stamped !== pinnedWebappVersion(pinFile, read);
}

/** The switch of a build that is to ship the diagrams plugin without its editor on purpose. */
export const WITHOUT_DRAWIO = 'DREY_BUILD_WITHOUT_DRAWIO';

/**
 * What the plugin build does about the web app (D-192): `'present'` while the stamp names the pinned version — one
 * file read, nothing else; `'installed'` when the shared cache held it and `install()` copied it here (no network);
 * `'skipped'` when neither has it and the build was told to go without (`without`), said with `warn()`. Anything else
 * throws, naming `npm run fetch:drawio`: a build never downloads, and never quietly ships a diagrams plugin that
 * cannot draw. `log` and `warn` are the build's two lines out.
 */
export function ensureWebapp({ pinFile, stampFile, cacheDir, without, install, log, warn, read }) {
  if (!webappIsMissing(pinFile, stampFile, read)) {
    return 'present';
  }
  if (cacheHolds(cacheDir, pinnedWebappVersion(pinFile, read ?? readText), read)) {
    log(`draw.io: copying the web app from the shared cache ${cacheDir} …`);
    install();
    return 'installed';
  }
  if (without) {
    warn(`${WITHOUT_DRAWIO}=1: the diagrams plugin is built without its editor; a diagram tab will say so.`);
    return 'skipped';
  }
  throw new Error(`the draw.io web app is not in the shared cache (${cacheDir}): run \`npm run fetch:drawio\` once (the only step that downloads), or set ${WITHOUT_DRAWIO}=1 to build without the editor.`);
}

/** Name of the stamp file inside the web app, copied along with it: what the built copy holds. */
export const WEBAPP_STAMP = '.version';

/**
 * Whether the build has to copy the web app from `vendor/` into the plugin's output (about 58 MB, 1.3 s): yes unless
 * the built copy exists and its stamp names the version the source's stamp names. A missing or different stamp, or a
 * missing target folder, copies. `read` and `exists` are the file system, so a spec answers for a map.
 */
export function webappCopyNeeded({ sourceStamp, builtStamp, builtDir }, read = readText, exists = existsSync) {
  if (!exists(builtDir)) {
    return true;
  }
  let built;
  let source;
  try {
    built = read(builtStamp).trim();
    source = read(sourceStamp).trim();
  } catch {
    return true;
  }
  return source === '' || built !== source;
}

/**
 * Copies the cached release into the checkout's `vendor/webapp`, stamp last (a cut-short copy copies again). A copy,
 * not a link: removing a checkout, or cleaning it, can never reach the shared cache through it.
 */
export function installFromCache(cacheDir, version, target) {
  const { dir, stamp } = cachedWebappPaths(cacheDir, version);
  rmSync(target, { recursive: true, force: true });
  cpSync(dir, target, { recursive: true, filter: (file) => file !== stamp });
  cpSync(stamp, path.join(target, WEBAPP_STAMP));
}

/** Waits before the second, third and fourth try. */
const PAUSES_MS = [2_000, 10_000, 30_000];

/** A server that is briefly away (5xx, 429, no connection) is asked again; any other refusal is final. */
export async function fetchPatiently(url, { get = fetch, pause = (ms) => new Promise((done) => setTimeout(done, ms)) } = {}) {
  for (let attempt = 0; ; attempt++) {
    const answer = await get(url).catch((error) => error);
    if (!(answer instanceof Error) && answer.ok) {
      return answer;
    }
    const passing = answer instanceof Error || answer.status >= 500 || answer.status === 429;
    if (!passing || attempt === PAUSES_MS.length) {
      throw new Error(`download failed: ${answer instanceof Error ? (answer.cause?.message ?? answer.message) : answer.status} (${url})`);
    }
    await pause(PAUSES_MS[attempt]);
  }
}
