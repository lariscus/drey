/**
 * `npm run build:code-readers`: builds the readers of Go and C# into the cache of this machine (`code-readers.mjs`).
 * Needs Go, and the .NET SDK 10 with the workload `wasm-tools`. Takes about five minutes, mostly for C#, and nothing when this state
 * of the sources is built already. `bundle-code-facts.mjs` puts the result beside the reader of code.
 *
 *   go/      go-facts.wasm, and wasm_exec.js of the same Go
 *   csharp/  _framework/ with the runtime and Roslyn, and framework.zip with the reference assemblies of .NET
 *
 * Each with the licences of what is in it.
 */
import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BUILT, builtReaders, readersFolder, readerSources } from './code-readers.mjs';

function run(program, args, cwd, env = {}) {
  try {
    return execFileSync(program, args, { cwd, env: { ...process.env, ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1 << 26 });
  } catch (error) {
    throw new Error(error.code === 'ENOENT' ? `there is no \`${program}\` on the path` : `${error.stdout ?? ''}\n\`${program} ${args[0]}\` failed`, { cause: error });
  }
}

function buildGo(work, into) {
  run('go', ['run', './stdgen', 'std.zip'], work);
  run('go', ['build', '-trimpath', '-ldflags=-s -w', '-o', path.join(into, 'go-facts.wasm'), '.'], work, { GOOS: 'js', GOARCH: 'wasm' });
  const root = run('go', ['env', 'GOROOT'], work).trim();
  copyFileSync(path.join(root, 'lib', 'wasm', 'wasm_exec.js'), path.join(into, 'wasm_exec.js'));
  copyFileSync(path.join(root, 'LICENSE'), path.join(into, 'LICENSE.TXT'));
}

function buildCSharp(work, into) {
  const published = path.join(work, 'published');
  run('dotnet', ['publish', '-c', 'Release', '-o', published], work, { DOTNET_CLI_TELEMETRY_OPTOUT: '1', DOTNET_NOLOGO: '1' });
  cpSync(path.join(published, 'wwwroot', '_framework'), path.join(into, '_framework'), { recursive: true, filter: (file) => !/\.(map|d\.ts|gz|br)$/.test(file) });
  for (const file of ['framework.zip', 'LICENSE.TXT', 'THIRD-PARTY-NOTICES.TXT']) {
    copyFileSync(path.join(published, file), path.join(into, file));
  }
}

function buildAll(folder, draft) {
  for (const [language, build] of [['go', buildGo], ['csharp', buildCSharp]]) {
    const [work, into] = [path.join(draft, `${language}-work`), path.join(draft, language)];
    mkdirSync(into, { recursive: true });
    cpSync(path.join(readerSources, language), work, { recursive: true });
    build(work, into);
    rmSync(work, { recursive: true, force: true, maxRetries: 5 });
  }
  writeFileSync(path.join(draft, BUILT), `${path.basename(folder)}\n`);
  rmSync(folder, { recursive: true, force: true });
  renameSync(draft, folder);
}

const folder = readersFolder();
const draft = `${folder}.${process.pid}`;
try {
  if (builtReaders() === null) {
    buildAll(folder, draft);
  }
  console.log(`build:code-readers: ${folder}`);
} catch (error) {
  rmSync(draft, { recursive: true, force: true, maxRetries: 5 });
  console.error(`build:code-readers: ${error.message}`);
  process.exitCode = 1;
}
