/**
 * Puts the reader of code beside the main process as a program of its own, with the TypeScript it reads with:
 *
 *   packages/code-facts/src/main.ts -> dist-electron/code-facts/code-facts.js
 *   node_modules/typescript         -> dist-electron/code-facts/typescript/
 *
 * `codeFactsIn(<that folder>)` knows the two places. Nothing here is loaded before `CodeFactsProgram` starts it.
 * TypeScript stays a package of the checkout only: a build carries the compiler, the types of the language and the
 * licences, and none of its tools.
 */
import { build } from 'esbuild';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const into = path.join(repoRoot, 'dist-electron', 'code-facts');

// Names a package by where it is installed: a worktree borrows its `node_modules`, and the bundle would name the lender.
await build({
  absWorkingDir: repoRoot,
  preserveSymlinks: true,
  entryPoints: ['packages/code-facts/src/main.ts'],
  outfile: path.join(into, 'code-facts.js'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'es2022',
  logLevel: 'warning',
});

const from = path.join(repoRoot, 'node_modules', 'typescript');
const target = path.join(into, 'typescript');
const manifest = readFileSync(path.join(from, 'package.json'), 'utf8');
const copied = path.join(target, 'package.json');
// The manifest is copied last: where it is the same, the whole folder is.
if (!existsSync(copied) || readFileSync(copied, 'utf8') !== manifest) {
  rmSync(target, { recursive: true, force: true });
  mkdirSync(path.join(target, 'lib'), { recursive: true });
  const library = readdirSync(path.join(from, 'lib')).filter((name) => name === 'typescript.js' || /^lib\..*\.d\.ts$/.test(name));
  for (const file of [...library.map((name) => path.join('lib', name)), 'LICENSE.txt', 'ThirdPartyNoticeText.txt', 'package.json']) {
    copyFileSync(path.join(from, file), path.join(target, file));
  }
}
