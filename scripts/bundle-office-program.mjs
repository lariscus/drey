/**
 * Puts the program that reads a Word or Excel file into one file, over the file `tsc` made of it: it may read its own
 * folder and nothing else, so everything it needs stands in it.
 *
 *   electron/office-read/office-program.ts -> dist-electron/electron/office-read/office-program.js
 */
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Builds the program of the checkout at `root` as `outfile`. */
export async function bundleOfficeProgram(root, outfile) {
  await build({
    absWorkingDir: root,
    preserveSymlinks: true,
    entryPoints: ['electron/office-read/office-program.ts'],
    outfile,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'es2022',
    minify: true,
    legalComments: 'none',
    logLevel: 'warning',
  });
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await bundleOfficeProgram(repoRoot, path.join(repoRoot, 'dist-electron', 'electron', 'office-read', 'office-program.js'));
}
