/**
 * The build of a plugin that lies in a repository of its own: `main/index.ts` becomes one CommonJS file with everything it
 * imports, `renderer/index.ts` one ES module, beside them the files both read. What comes out is judged by the code the
 * installer of Drey uses, so what builds is what installs.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { packageProblems, readManifest } from '../../../electron/plugin-host/package-check';
import { classifyArchivePath } from '../../../electron/plugin-host/plugin-archive';
import { TextAreas, checkPluginCatalog } from '../../../electron/plugin-host/plugin-catalog';
import { hostVersions } from '../../../electron/plugin-host/plugin-requirements';
import { copyStaticFiles, missingFiles } from '../../plugin-renderer.mjs';
import { iconWarnings } from './icon-check.mjs';
import { unloadedSheets } from './stylesheet-check.mjs';

const SHARED_OPTIONS = { bundle: true, target: 'es2022', sourcemap: true, logLevel: 'silent' };

/** The Drey of the kit: its version, its icon names and the plugins it brings (`tools-package.mjs` writes the file). */
const kitHost = () => JSON.parse(readFileSync(new URL('./drey.json', import.meta.url), 'utf8'));

/**
 * Builds the folder `plugin` into `out`, which is replaced; default is `dist/<id>` beside it. Returns id, version and
 * `out`. Throws with every reason Drey would have to refuse it, or for a stylesheet Drey would never load, and leaves no
 * build behind then. What Drey takes and then shows otherwise than meant is said on stderr and returned as `warnings`.
 */
export async function buildPlugin({ plugin, out, host = kitHost() }) {
  const manifest = manifestOf(plugin);
  const target = path.resolve(out ?? path.join(plugin, '..', 'dist', manifest.id));
  clear(target, manifest.id);
  const { sources, bundled } = await writeFiles(path.resolve(plugin), target);
  const problems = await refusals(target, manifest, host);
  const missing = missingFiles(plugin, target);
  const unloaded = problems.length > 0 ? null : missing.length > 0 ? `plugin.json names files the build does not have: ${missing.join(', ')}` : unloadedSheets(path.resolve(plugin), target, manifest.css ?? [], bundled);
  if (problems.length > 0 || unloaded !== null) {
    rmSync(target, { recursive: true, force: true });
    if (unloaded !== null) throw new Error(unloaded);
    refuse(problems);
  }
  const warnings = iconWarnings(sources, host.icons);
  for (const warning of warnings) console.warn(`Warning: ${warning}`);
  return { id: manifest.id, version: manifest.version, out: target, warnings };
}

function refuse(problems) {
  throw new Error(`Drey would refuse this plugin:\n${problems.map((problem) => `- ${problem}`).join('\n')}`);
}

function manifestOf(plugin) {
  const file = path.join(plugin, 'plugin.json');
  if (!existsSync(file)) throw new Error(`There is no plugin.json in ${path.resolve(plugin)}. Name the folder that holds it, such as "plugin".`);
  const read = readManifest(readFileSync(file, 'utf8'));
  if ('problem' in read) refuse([read.problem.message]);
  return read.manifest;
}

/** Writes the build and returns the files of the plugin itself that went into its window side, and the stylesheets its code imports. */
async function writeFiles(plugin, out) {
  let [sources, bundled] = [[], []];
  mkdirSync(out, { recursive: true });
  cpSync(path.join(plugin, 'plugin.json'), path.join(out, 'plugin.json')); // first, so that a build that fails is known as one
  const [main, renderer] = ['main', 'renderer'].map((side) => path.join(plugin, side, 'index.ts'));
  if (existsSync(main)) {
    await build({ ...SHARED_OPTIONS, entryPoints: [main], outfile: path.join(out, 'main', 'index.js'), platform: 'node', format: 'cjs', external: ['electron'] });
    writeFileSync(path.join(out, 'main', 'package.json'), '{ "type": "commonjs" }\n'); // the project around `dist/` may say "module"
  }
  if (existsSync(renderer)) {
    const { metafile } = await build({ ...SHARED_OPTIONS, entryPoints: [renderer], outfile: path.join(out, 'renderer', 'index.js'), platform: 'browser', format: 'esm', plugins: [onlyDrey], metafile: true });
    sources = ownSources(plugin, Object.keys(metafile.inputs));
    bundled = Object.keys(metafile.inputs).filter((file) => file.endsWith('.css'));
    copyStaticFiles(path.join(plugin, 'renderer'), path.join(out, 'renderer'));
  }
  for (const file of ['strings.en.json', 'prompts']) if (existsSync(path.join(plugin, file))) cpSync(path.join(plugin, file), path.join(out, file), { recursive: true });
  if (existsSync(path.join(plugin, 'vendor'))) cpSync(path.join(plugin, 'vendor'), out, { recursive: true });
  return { sources, bundled };
}

/** Of the files a bundle read, those in the plugin's folder: what `@drey/*` brings is not the author's. */
function ownSources(plugin, inputs) {
  const root = realpathSync(plugin);
  return inputs
    .map((input) => path.resolve(input))
    .filter((file) => /\.[cm]?[jt]sx?$/.test(file) && existsSync(file))
    .filter((file) => !path.relative(root, realpathSync(file)).startsWith('..') && !file.includes('node_modules'));
}

/** Every reason to refuse the built folder, each with its rule and an allowed example. */
async function refusals(out, manifest, { drey, plugins }) {
  const versions = hostVersions(drey);
  const host = { versions, isBuiltin: (id) => plugins.some((plugin) => plugin.id === id) };
  const files = new Set(installedFiles(out).map(({ name }) => name));
  const problems = packageProblems(manifest, files, host).map(({ reason, message }) => (reason === 'api-version' ? `${message} ${lowestVersions(versions)}` : message));
  const others = plugins.filter(({ id }) => id !== manifest.id);
  return [...problems, ...(await checkPluginCatalog(out, manifest, new TextAreas([others, [manifest]]))).problems];
}

const lowestVersions = ({ sdk, drey }) => `"requires" in plugin.json names the lowest versions the plugin needs, here at most { "sdk": "${sdk.major}.${sdk.minor}", "drey": "${drey}" }.`;

/** The files of a built plugin that the installer takes, sorted, with forward slashes; it leaves hidden files out. */
export function installedFiles(out) {
  const names = readdirSync(out, { recursive: true }).map((name) => name.replaceAll('\\', '/')).sort();
  return names
    .map((name) => ({ name, file: path.join(out, name) }))
    .filter(({ name, file }) => !statSync(file).isDirectory() && classifyArchivePath(name) === 'ok')
    .map(({ name, file }) => ({ name, data: readFileSync(file), mode: statSync(file).mode }));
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
