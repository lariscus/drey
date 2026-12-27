/**
 * Bundles the main window's preload (and, below, those of the smaller windows) into ONE file with no runtime
 * `require()` besides `electron`:
 *
 *   electron/preload.ts -> dist-electron/electron/preload.js
 *
 * The main window is sandboxed (ADR-0001), and a sandboxed
 * preload may only `require` a handful of built-ins — never a sibling file.
 * `tsc` emits `preload.js` with `require('../shared/ipc-api')`, which would
 * fail to run there and leave `window.dreyApi` undefined. This step runs
 * after `tsc` and replaces that file with the bundle; tsc stays the
 * typecheck, esbuild only inlines.
 * Not chosen: channel names copied by hand into the preload (they drift), and bundling the whole main process.
 */
import { build } from 'esbuild';
import { copyFile, cp, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

await build({
  entryPoints: [path.join(repoRoot, 'electron', 'preload.ts')],
  outfile: path.join(repoRoot, 'dist-electron', 'electron', 'preload.js'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'es2022',
  external: ['electron'],
  sourcemap: true,
  logLevel: 'warning',
});

// The service window's preload (req-165): its window is sandboxed too.
await build({
  entryPoints: [path.join(repoRoot, 'electron', 'service-window', 'service-window-preload.ts')],
  outfile: path.join(repoRoot, 'dist-electron', 'electron', 'service-window', 'service-window-preload.js'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'es2022',
  external: ['electron'],
  sourcemap: true,
  logLevel: 'warning',
});

// The quick capture slip: its preload, and its page (`apps/quick-capture`), which the main process serves itself.
await build({
  entryPoints: [path.join(repoRoot, 'electron', 'quick-capture', 'capture-preload.ts')],
  outfile: path.join(repoRoot, 'dist-electron', 'electron', 'quick-capture', 'capture-preload.js'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'es2022',
  external: ['electron'],
  sourcemap: true,
  logLevel: 'warning',
});
const capturePage = path.join(repoRoot, 'apps', 'quick-capture', 'src');
await build({
  entryPoints: [path.join(capturePage, 'page.ts'), path.join(capturePage, 'page.css')],
  outdir: path.join(repoRoot, 'dist-electron', 'quick-capture'),
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
  minifySyntax: true,
  minifyWhitespace: true,
  logLevel: 'warning',
});
await copyFile(path.join(capturePage, 'index.html'), path.join(repoRoot, 'dist-electron', 'quick-capture', 'index.html'));

// The picture desk: the page of a window nobody sees, without a preload.
const deskPage = path.join(repoRoot, 'apps', 'picture-desk', 'src');
await build({
  entryPoints: [path.join(deskPage, 'page.ts')],
  outdir: path.join(repoRoot, 'dist-electron', 'picture-desk'),
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
  external: ['/pdf.js'],
  minifySyntax: true,
  minifyWhitespace: true,
  logLevel: 'warning',
});
await copyFile(path.join(deskPage, 'index.html'), path.join(repoRoot, 'dist-electron', 'picture-desk', 'index.html'));

// What draws the pages of a PDF there: Mozilla's PDF.js, its worker, and the decoders of scans. Files of their own, since a picture needs none of them.
const desk = path.join(repoRoot, 'dist-electron', 'picture-desk');
const pdfjs = path.join(repoRoot, 'node_modules', 'pdfjs-dist');
await mkdir(path.join(desk, 'wasm'), { recursive: true });
await copyFile(path.join(pdfjs, 'build', 'pdf.min.mjs'), path.join(desk, 'pdf.js'));
await copyFile(path.join(pdfjs, 'build', 'pdf.worker.min.mjs'), path.join(desk, 'pdf.worker.js'));
for (const decoder of ['jbig2.wasm', 'openjpeg.wasm', 'qcms_bg.wasm']) {
  await copyFile(path.join(pdfjs, 'wasm', decoder), path.join(desk, 'wasm', decoder));
}
// What a PDF may name without bringing it: Adobe's tables of Japanese, Chinese and Korean characters, and the two fonts of signs.
await mkdir(path.join(desk, 'fonts'), { recursive: true });
await cp(path.join(pdfjs, 'cmaps'), path.join(desk, 'cmaps'), { recursive: true });
for (const font of ['FoxitSymbol.pfb', 'FoxitDingbats.pfb']) {
  await copyFile(path.join(pdfjs, 'standard_fonts', font), path.join(desk, 'fonts', font));
}
