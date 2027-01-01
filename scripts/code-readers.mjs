/**
 * Where the built readers of Go and C# lie (`packages/code-facts/readers`), and under which name. They are WebAssembly, the
 * same file for every system, and need Go and the .NET SDK to build. So they are built once for each state of their
 * sources, into a cache outside every checkout: a worktree has them without building, and a build goes without
 * them where nobody has built them yet.
 */
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CACHE_DIR_ENV, drawioCacheDir } from './fetch-drawio-lib.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Moves the cache (a CI runner, a second drive). */
const READERS_ENV = 'DREY_CODE_READERS';
export const readerSources = path.join(repoRoot, 'packages', 'code-facts', 'readers');
/** Written last: a folder without it is a build that broke off. */
export const BUILT = 'built.txt';

/** Beside the one of draw.io, which knows the place for each system. */
function cacheDir(env) {
  return env[READERS_ENV] ? path.resolve(env[READERS_ENV]) : path.join(path.dirname(drawioCacheDir({ env: { ...env, [CACHE_DIR_ENV]: '' } })), 'code-readers');
}

/** The sources and the steps that build them, whatever line ends a checkout has. */
function stateOfSources() {
  const files = readdirSync(readerSources, { recursive: true }).map(String).filter((file) => /\.(go|mod|cs|csproj|json)$/.test(file) && !/(^|[\\/])(bin|obj)[\\/]/.test(file)).sort();
  const hash = createHash('sha256');
  for (const file of [...files.map((name) => path.join(readerSources, name)), path.join(repoRoot, 'scripts', 'build-code-readers.mjs')]) {
    hash.update(`${path.relative(repoRoot, file).replaceAll('\\', '/')}\n${readFileSync(file, 'utf8').replaceAll('\r\n', '\n')}\n`);
  }
  return hash.digest('hex').slice(0, 16);
}

/** The folder for the readers of these sources, with `go/` and `csharp/` in it once they are built. */
export const readersFolder = (env = process.env) => path.join(cacheDir(env), stateOfSources());

/** The same, or null where nobody has built them. */
export function builtReaders(env = process.env) {
  const folder = readersFolder(env);
  return existsSync(path.join(folder, BUILT)) ? folder : null;
}
