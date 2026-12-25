/**
 * The build stamp (req-51): which code a Drey Service serves, its own and
 * its parts'. A content hash over each entry module, every module it
 * requires from the build (its relative `require` closure), the texts
 * the parts ship with and whatever lies beside a plugin's entry, plus the newest mtime among them. A dev rebuild rewrites every file, so
 * a date alone would retire a service, and hand over its live workers, on
 * each restart of Drey:
 *
 * - equal hashes: the same code, whatever the mtimes, the service stays;
 * - different hashes: the newer build wins (`builtAt`), so two Drey
 *   checkouts sharing one service home never retire each other in a loop.
 *
 * Format: `<builtAt ISO>#<hash>`. A stamp without `#` compares by date only.
 */
import { realPathOf } from './real-path';
import * as crypto from 'node:crypto';
import { promises as fsp } from 'node:fs';
import * as path from 'node:path';

/** A relative `require("./x")` / `require("../x")` as tsc emits it. */
const RELATIVE_REQUIRE = /\brequire\("(\.{1,2}\/[^"]+)"\)/g;

export interface ParsedStamp {
  readonly builtAt: string;
  /** Null for a stamp without one: it compares by date only. */
  readonly hash: string | null;
}

export function parseStamp(stamp: string): ParsedStamp {
  const cut = stamp.indexOf('#');
  return cut < 0 ? { builtAt: stamp, hash: null } : { builtAt: stamp.slice(0, cut), hash: stamp.slice(cut + 1) };
}

export function formatStamp(builtAt: string, hash: string): string {
  return `${builtAt}#${hash}`;
}

/**
 * The retirement decision's ordered core: retire only a service whose
 * build is OLDER than the client's own. Two Drey checkouts share one
 * service home, so an inequality would have the instances retire each
 * other's service in an endless loop, the newest build's serves
 * both, and only a genuinely outdated one is replaced.
 */
export function isOlderBuild(serviceBuild: string, clientBuild: string): boolean {
  const service = Date.parse(parseStamp(serviceBuild).builtAt);
  const client = Date.parse(parseStamp(clientBuild).builtAt);
  return Number.isFinite(service) && Number.isFinite(client) && service < client;
}

/**
 * Stale = the running service is other code than this build and older. The
 * same code hash is never stale, however much newer the files on disk are.
 * A damaged `service.lock` may name no build: that service counts as stale.
 */
export function isStaleService(serviceBuild: string | null | undefined, clientBuild: string | null): boolean {
  if (clientBuild === null) {
    return false;
  }
  if (typeof serviceBuild !== 'string') {
    return true;
  }
  const serviceHash = parseStamp(serviceBuild).hash;
  if (serviceHash !== null && serviceHash === parseStamp(clientBuild).hash) {
    return false;
  }
  return isOlderBuild(serviceBuild, clientBuild);
}

/** The entry plus every built module it reaches through relative requires. */
export async function requireClosure(entry: string): Promise<readonly string[]> {
  const seen = new Set<string>();
  const queue = [path.resolve(entry)];
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) {
      continue;
    }
    const text = await fsp.readFile(file, 'utf8').catch(() => null);
    if (text === null) {
      continue;
    }
    seen.add(file);
    for (const match of text.matchAll(RELATIVE_REQUIRE)) {
      const resolved = await resolveModule(path.resolve(path.dirname(file), match[1]!));
      if (resolved !== null && !seen.has(resolved)) {
        queue.push(resolved);
      }
    }
  }
  return [...seen].sort();
}

async function resolveModule(base: string): Promise<string | null> {
  for (const candidate of [base, `${base}.js`, path.join(base, 'index.js')]) {
    const stat = await fsp.stat(candidate).catch(() => null);
    if (stat?.isFile() === true) {
      return candidate;
    }
  }
  return null;
}

/** Code that runs in the service: an entry with every module it requires, and the folders of files it ships with. */
export interface StampedCode {
  readonly entry: string;
  readonly folders?: readonly string[];
  /** The entry is a plugin's: whatever ships in its folder counts, since the part may read or start it by a path. */
  readonly ofPlugin?: true;
}

/** Every file below `folder`; none when it is not there. By hand: `readdir`'s `recursive` does not reach into an asar. */
async function filesBelow(folder: string): Promise<string[]> {
  const entries = await fsp.readdir(folder, { withFileTypes: true }).catch(() => []);
  const found = await Promise.all(entries.map((entry) => (entry.isDirectory() ? filesBelow(path.join(folder, entry.name)) : [path.join(folder, entry.name)])));
  return found.flat();
}

/** What Drey keeps in a plugin's folder beside what the plugin ships: its settings, and copies of a damaged file of them. */
export const isPluginSettings = (name: string): boolean => /^config\.json(\.|$)/.test(name);

/**
 * What ships in the folder of a plugin's entry. Where that is the plugin's own folder, its window side runs in Drey and
 * its settings are no build.
 */
async function filesBesideEntry(entry: string): Promise<string[]> {
  const folder = path.dirname(entry);
  const files = await filesBelow(folder);
  const manifest = await fsp.readFile(path.join(folder, 'plugin.json'), 'utf8').catch(() => null);
  if (manifest === null) {
    return files;
  }
  const { renderer } = JSON.parse(manifest) as { readonly renderer?: string };
  const windowSide = renderer === undefined ? null : path.normalize(renderer).split(path.sep)[0]!;
  return files.filter((file) => {
    const first = path.relative(folder, file).split(path.sep)[0]!;
    return first !== windowSide && !isPluginSettings(first);
  });
}

/**
 * The stamp of a build. The hash covers, for each entry in the order given, the path of every file relative to that
 * entry's folder and its bytes, so two checkouts with the same code agree. An entry named twice counts once, with the
 * folders of both.
 */
export async function buildStamp(code: readonly StampedCode[]): Promise<string> {
  const folders = new Map<string, Set<string>>();
  const ofPlugins = new Set(code.filter(({ ofPlugin }) => ofPlugin === true).map(({ entry }) => realPathOf(entry)));
  for (const { entry, folders: own = [] } of code) {
    const known = folders.get(realPathOf(entry)) ?? new Set<string>();
    own.forEach((folder) => known.add(realPathOf(folder)));
    folders.set(realPathOf(entry), known);
  }
  const hash = crypto.createHash('sha256');
  let newest = 0;
  for (const [entry, shipped] of folders) {
    const files = [...(await requireClosure(entry)), ...(await Promise.all([...shipped].map(filesBelow))).flat(), ...(ofPlugins.has(entry) ? await filesBesideEntry(entry) : [])];
    const nameOf = (file: string): string => path.relative(path.dirname(entry), file).split(path.sep).join('/');
    // By the relative name: the order must not hang on where the checkout lies.
    for (const [name, file] of [...new Map(files.map((one) => [nameOf(one), one]))].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
      const [bytes, stat] = await Promise.all([fsp.readFile(file), fsp.stat(file)]);
      hash.update(name);
      hash.update('\0');
      hash.update(bytes);
      hash.update('\0');
      newest = Math.max(newest, stat.mtimeMs);
    }
  }
  return formatStamp(new Date(newest).toISOString(), hash.digest('hex').slice(0, 16));
}
