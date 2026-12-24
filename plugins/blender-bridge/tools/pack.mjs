/**
 * Builds the installable package folder of the Blender bridge (req-638).
 *
 * The plugin's main side uses two modules of the repo's `shared/` at runtime
 * (`shared/llm`'s `assemble`, the one prompt assembler the SDK asks for, and
 * `shared/config`'s context-window rule). Built into the app they resolve
 * next to `dist-electron/`; a plugin installed from a `.zip` lives in
 * `<userData>/plugins/blender-bridge/`, where those paths do not exist.
 * So the package's `main/index.js` is one bundle with everything but
 * `electron` inside. The renderer is the build's own bundle.
 *
 *   node scripts/build-plugins.mjs
 *   node plugins/blender-bridge/tools/pack.mjs <out-folder>
 *   Compress-Archive -Path <out-folder>\* -DestinationPath blender-bridge.zip
 */
import { build } from 'esbuild';
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const plugin = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.join(plugin, '..', '..');
const built = path.join(repo, 'dist-electron', 'plugins', 'blender-bridge');
const out = process.argv[2];
if (out === undefined) {
  console.error('usage: node pack.mjs <out-folder>');
  process.exit(1);
}
if (!existsSync(path.join(built, 'renderer', 'index.js'))) {
  console.error('run node scripts/build-plugins.mjs first');
  process.exit(1);
}
rmSync(out, { recursive: true, force: true });
mkdirSync(path.join(out, 'renderer'), { recursive: true });
cpSync(path.join(plugin, 'plugin.json'), path.join(out, 'plugin.json'));
cpSync(path.join(built, 'strings.en.json'), path.join(out, 'strings.en.json'));
cpSync(path.join(built, 'renderer', 'index.js'), path.join(out, 'renderer', 'index.js'));
cpSync(path.join(built, 'renderer', 'blender-bridge.css'), path.join(out, 'renderer', 'blender-bridge.css'));
await build({
  entryPoints: [path.join(plugin, 'main', 'index.ts')],
  outfile: path.join(out, 'main', 'index.js'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  external: ['electron'],
  logLevel: 'warning',
});
console.log(`package folder written to ${out}`);
