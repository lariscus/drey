/**
 * Rebuilds `renderer/three.bundle.mjs` from an unpacked three.js npm package
 * (req-637). Not part of the build: the bundle is committed, pinned in
 * `three-version.json`. To update three.js, download the tarball the owner
 * approved, unpack it into an empty folder, run
 *
 *   node plugins/model-viewer/tools/build-three.mjs <unpacked>/package
 *
 * then put the new version, both SHA-256 digests and the licence text
 * (`renderer/three.LICENSE.txt`) into place and re-run the plugin's specs.
 * The loaders import the bare specifier `three`, which a page loading
 * files over `plugin://` cannot resolve, so they are bundled together with
 * the core into one ES module.
 */
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pkg = process.argv[2];
if (pkg === undefined) {
  console.error('usage: node build-three.mjs <unpacked three package folder>');
  process.exit(1);
}
await build({
  entryPoints: [path.join(here, 'three-entry.js')],
  bundle: true,
  format: 'esm',
  minify: true,
  legalComments: 'eof',
  outfile: path.join(here, '..', 'renderer', 'three.bundle.mjs'),
  alias: { three: path.join(pkg, 'build', 'three.module.js'), 'three/examples': path.join(pkg, 'examples') },
  logLevel: 'warning',
});
console.log('renderer/three.bundle.mjs written');
