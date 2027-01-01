/**
 * Puts the reader of code beside the main process as a program of its own (`reader-bundle.mjs`):
 *
 *   packages/code-facts/src/main.ts       -> dist-electron/code-facts/code-facts.js
 *   the cache of `build-code-readers.mjs` -> dist-electron/code-facts/go/ and csharp/
 *
 * Without the second, Go and C# are named as not read. `codeFactsIn(<that folder>)` knows the places in it. Nothing here
 * is loaded before `CodeFactsProgram` starts it.
 */
import { cpSync, existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILT, builtReaders } from './code-readers.mjs';
import { bundleReader } from './reader-bundle.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const into = path.join(repoRoot, 'dist-electron', 'code-facts');

/** The stamp is copied last: where it is the same, both folders are. */
function copyReaders() {
  const from = process.env['DREY_BUILD_WITHOUT_CODE_READERS'] === '1' ? null : builtReaders();
  const stampOf = (folder) => (folder !== null && existsSync(path.join(folder, BUILT)) ? readFileSync(path.join(folder, BUILT), 'utf8') : null);
  if (from === null) {
    console.log('code-facts: without the readers of Go and C# (npm run build:code-readers)');
  } else if (stampOf(from) === stampOf(into)) {
    return;
  }
  for (const name of [BUILT, 'go', 'csharp']) {
    rmSync(path.join(into, name), { recursive: true, force: true });
  }
  for (const name of from === null ? [] : ['go', 'csharp', BUILT]) {
    cpSync(path.join(from, name), path.join(into, name), { recursive: true });
  }
}

await bundleReader({ entry: 'packages/code-facts/src/main.ts', into, file: 'code-facts.js' });
copyReaders();
