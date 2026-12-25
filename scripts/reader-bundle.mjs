/**
 * Puts a program with the reader of code in it into a folder of its own, with the TypeScript it reads with:
 *
 *   <entry>                 -> <into>/<file>
 *   node_modules/typescript -> <into>/typescript/
 *
 * TypeScript stays a package of the checkout only: a build carries the compiler, the types of the language and the
 * licences, and none of its tools.
 */
import { build } from 'esbuild';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Builds `entry` (from the top of the checkout) as `file` in the folder `into`. */
export async function bundleReader({ entry, into, file }) {
  // Names a package by where it is installed: a worktree borrows its `node_modules`, and the bundle would name the lender.
  await build({
    absWorkingDir: repoRoot,
    preserveSymlinks: true,
    entryPoints: [entry],
    outfile: path.join(into, file),
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'es2022',
    logLevel: 'warning',
  });
  copyCompiler(path.join(into, 'typescript'));
}

/** The manifest is copied last: where it is the same, the whole folder is. */
function copyCompiler(target) {
  const from = path.join(repoRoot, 'node_modules', 'typescript');
  const manifest = readFileSync(path.join(from, 'package.json'), 'utf8');
  const copied = path.join(target, 'package.json');
  if (existsSync(copied) && readFileSync(copied, 'utf8') === manifest) return;
  rmSync(target, { recursive: true, force: true });
  mkdirSync(path.join(target, 'lib'), { recursive: true });
  const library = readdirSync(path.join(from, 'lib')).filter((name) => name === 'typescript.js' || /^lib\..*\.d\.ts$/.test(name));
  for (const file of [...library.map((name) => path.join('lib', name)), 'LICENSE.txt', 'ThirdPartyNoticeText.txt', 'package.json']) {
    copyFileSync(path.join(from, file), path.join(target, file));
  }
}
