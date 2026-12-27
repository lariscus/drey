/**
 * Puts the program that reads a PDF into ONE file with the two parts of Mozilla's PDF.js that reading text needs, over
 * the file `tsc` made of it:
 *
 *   electron/pdf-text/pdf-program.ts -> dist-electron/electron/pdf-text/pdf-program.js
 *
 * PDF.js stays a package of the checkout only: a build carries neither its fonts, character tables and decoders nor
 * `@napi-rs/canvas`, which it wants for drawing. In a file of this format it does not even look for that one, because
 * `import.meta.url` is empty.
 */
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Builds the program of the checkout at `root` as `outfile`. `instead`: other files for some of its packages, for the spec that looks around from where PDF.js runs. */
export async function bundlePdfProgram(root, outfile, instead = {}) {
  await build({
    absWorkingDir: root,
    preserveSymlinks: true,
    entryPoints: ['electron/pdf-text/pdf-program.ts'],
    outfile,
    alias: instead,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'es2022',
    minify: true,
    legalComments: 'none',
    logOverride: { 'empty-import-meta': 'silent' },
    logLevel: 'warning',
  });
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await bundlePdfProgram(repoRoot, path.join(repoRoot, 'dist-electron', 'electron', 'pdf-text', 'pdf-program.js'));
}
