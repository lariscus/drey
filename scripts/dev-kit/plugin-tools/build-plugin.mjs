/**
 * Builds a plugin that lies in a repository of its own into the folder Drey loads: `main/index.ts` as one CommonJS file
 * with everything it imports, `renderer/index.ts` as one ES module, and the files both read.
 *
 *   node node_modules/@drey/plugin-tools/build-plugin.mjs <plugin folder> [--out <folder>]      default: dist/<id> beside the plugin folder
 */
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { copyStaticFiles, missingSheets } from '../../plugin-renderer.mjs';

const SHARED_OPTIONS = { bundle: true, target: 'es2022', sourcemap: true, logLevel: 'silent' };

/** Builds `plugin` into `out`, which is replaced. Throws with every problem named. */
export async function buildPlugin({ plugin, out }) {
  const manifest = JSON.parse(readFileSync(path.join(plugin, 'plugin.json'), 'utf8'));
  clear(out, manifest.id);
  mkdirSync(out, { recursive: true });
  cpSync(path.join(plugin, 'plugin.json'), path.join(out, 'plugin.json')); // first, so that a build that fails is known as one
  const [main, renderer] = ['main', 'renderer'].map((side) => path.join(plugin, side, 'index.ts'));
  if (existsSync(main)) {
    await build({ ...SHARED_OPTIONS, entryPoints: [main], outfile: path.join(out, 'main', 'index.js'), platform: 'node', format: 'cjs', external: ['electron'] });
    writeFileSync(path.join(out, 'main', 'package.json'), '{ "type": "commonjs" }\n'); // the project around `dist/` may say "module"
  }
  if (existsSync(renderer)) {
    await build({ ...SHARED_OPTIONS, entryPoints: [renderer], outfile: path.join(out, 'renderer', 'index.js'), platform: 'browser', format: 'esm', plugins: [onlyDrey] });
    copyStaticFiles(path.join(plugin, 'renderer'), path.join(out, 'renderer'));
  }
  for (const file of ['strings.en.json', 'prompts']) if (existsSync(path.join(plugin, file))) cpSync(path.join(plugin, file), path.join(out, file), { recursive: true });
  if (existsSync(path.join(plugin, 'vendor'))) cpSync(path.join(plugin, 'vendor'), out, { recursive: true });
  const absent = [manifest.main, manifest.renderer].filter((file) => file && !existsSync(path.join(out, file)));
  const missing = [...absent, ...missingSheets(plugin, out)];
  if (missing.length > 0) throw new Error(`plugin.json names files the build did not produce: ${missing.join(', ')}`);
}

/** Only an empty folder or an earlier build of the same plugin is replaced. */
function clear(out, id) {
  const built = path.join(out, 'plugin.json');
  if (existsSync(out) && !(existsSync(built) && JSON.parse(readFileSync(built, 'utf8')).id === id)) throw new Error(`${out} is there and holds no build of ${id}`);
  rmSync(out, { recursive: true, force: true });
}

/**
 * The window side takes packages from the host: a bundler would inline one without complaint, and a second copy of
 * CodeMirror breaks the editor silently. What Drey's own packages give a plugin may be bundled.
 */
const onlyDrey = {
  name: 'only-drey',
  setup(bundle) {
    bundle.onResolve({ filter: /^[^./]/ }, ({ kind, path: name, importer }) => {
      if (kind === 'entry-point' || /^@drey\/(?:plugin-sdk|kernel|companion|ui)(?:\/|$)/.test(name)) return null;
      const text = `${path.relative(process.cwd(), importer)} imports the package "${name}" at run time. The window side takes what it needs from the host through api.* and imports packages as types only.`;
      return { errors: [{ text }] };
    });
  },
};

async function main([plugin = '.', option, given]) {
  const { id } = JSON.parse(readFileSync(path.join(plugin, 'plugin.json'), 'utf8'));
  const out = option === '--out' && given ? path.resolve(given) : path.resolve(plugin, '..', 'dist', id);
  await buildPlugin({ plugin: path.resolve(plugin), out });
  console.log(`built ${id} into ${out}`);
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.errors?.map(({ text }) => text).join('\n') ?? error.message);
    process.exitCode = 1;
  });
}
