/** What the sample proves in the consumer's folder. Every check returns what is wrong, in words; an empty list is good. */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import ts from 'typescript';
import { PACKAGES } from './layout.mjs';

const STRICT = { target: ts.ScriptTarget.ES2022, strict: true, noImplicitOverride: true, esModuleInterop: true, skipLibCheck: false };
/** A plugin's main part: CommonJS that may load ES modules (`node20`; the older `node16` refuses that), without a DOM. */
const MAIN = { ...STRICT, module: ts.ModuleKind.Node20, moduleResolution: ts.ModuleResolutionKind.Node16, lib: ['lib.es2022.d.ts'], types: ['node'], outDir: 'out' };
const WINDOW = { ...STRICT, module: ts.ModuleKind.ES2022, moduleResolution: ts.ModuleResolutionKind.Bundler, lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'], types: ['node'], noEmit: true };

/** Every entry of every package: `{ specifier, code }`. Stylesheets and texts have no types. */
export function entriesOf(folder) {
  return PACKAGES.flatMap(({ name }) => {
    const { exports } = JSON.parse(readFileSync(path.join(folder, 'node_modules', name, 'package.json'), 'utf8'));
    return Object.entries(exports).filter(([, target]) => typeof target === 'object').map(([entry, target]) => ({ specifier: name + entry.slice(1), code: 'default' in target }));
  });
}

/** Errors in the sample or in the types of the packages; what other npm packages' types say is not ours. */
function typeErrors(folder, files, options) {
  const program = ts.createProgram(files.map((file) => path.join(folder, file)), { ...options, outDir: path.join(folder, 'out'), rootDir: folder });
  const ours = ts.getPreEmitDiagnostics(program).filter(({ file }) => !file || !file.fileName.includes('/node_modules/') || file.fileName.includes('/node_modules/@drey/'));
  if (!options.noEmit) program.emit();
  return ours.map((d) => `${d.file ? path.relative(folder, d.file.fileName) : ''}: ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`);
}

export const checkMainTypes = ({ folder }) => typeErrors(folder, ['main.ts'], MAIN);

export function checkWindowTypes({ folder }) {
  const all = entriesOf(folder).map(({ specifier }, at) => `export type * as e${at} from '${specifier}';\n`);
  writeFileSync(path.join(folder, 'all-entries.ts'), all.join(''));
  return typeErrors(folder, ['renderer.ts', 'sample.spec.ts', 'all-entries.ts'], WINDOW);
}

const EXPECTED = { text: 'Hello Drey', base: true, focus: 'one thing', manifest: true, lock: true, refusal: true, tool: 'web_search' };

/** Runs the compiled main side with plain Node: CommonJS that `require`s the packages. */
export function checkMainRuns({ folder }) {
  writeFileSync(path.join(folder, 'out/plugin.json'), readFileSync(path.join(folder, 'plugin.json')));
  const run = spawnSync(process.execPath, ['out/main.js'], { cwd: folder, encoding: 'utf8' });
  const line = run.stdout.trim();
  return run.status === 0 && line === JSON.stringify(EXPECTED) ? [] : [`the main side said: ${line || run.stderr}`];
}

/** Every entry with code loads in Node, by `import` and by `require`, and both give the same module. */
export function checkEntriesLoad({ folder }) {
  const entries = entriesOf(folder).filter(({ code }) => code).map(({ specifier }) => specifier);
  const script = `import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
for (const name of ${JSON.stringify(entries)}) {
  try { const loaded = await import(name); if (require(name) !== loaded) console.log(name + ': require gives a second copy'); }
  catch (error) { console.log(name + ': ' + error.message); }
}`;
  writeFileSync(path.join(folder, 'load-all.mjs'), script);
  const run = spawnSync(process.execPath, ['load-all.mjs'], { cwd: folder, encoding: 'utf8' });
  return [...run.stdout.split('\n'), run.status === 0 ? '' : run.stderr].filter((line) => line.trim() !== '');
}

/** Bundles the window side for a browser, the way a plugin's window part and the phone page are bundled, and its styles. */
export async function checkBundles({ folder }) {
  const options = { absWorkingDir: folder, bundle: true, write: false, metafile: true, logLevel: 'silent', platform: 'browser', target: 'es2022' };
  try {
    const { metafile } = await build({ ...options, entryPoints: ['renderer.ts'], format: 'esm', outdir: 'out', splitting: true });
    const main = await build({ ...options, entryPoints: ['main.ts'], format: 'cjs', platform: 'node', outfile: 'out/bundled.js' });
    const styles = await build({ ...options, entryPoints: ['sample.css'], outfile: 'out/sample.css' });
    const css = styles.outputFiles[0].text;
    const missing = ['--text-primary:', '.pc-head'].filter((part) => !css.includes(part)).map((part) => `the styles lack ${part}`);
    return [...missing, ...twoCopies(metafile), ...twoCopies(main.metafile)];
  } catch (error) {
    return error.errors?.map((e) => e.text) ?? [String(error)];
  }
}

/** Libraries that must be there once; a second path for one of them is a second instance. */
function twoCopies({ inputs }) {
  return ['@codemirror/state', '@codemirror/view', '@drey/kernel'].flatMap((name) => {
    const places = new Set(Object.keys(inputs).filter((file) => file.includes(`node_modules/${name}/`)).map((file) => file.split(`node_modules/${name}/`)[0] + (name.startsWith('@codemirror') ? path.extname(file) : '')));
    return places.size > 1 ? [`${name} is bundled ${places.size} times`] : [];
  });
}

/** One small vitest run in the consumer's folder; the repository's queue is for the suites of the repository. */
export function checkVitest({ folder }) {
  writeFileSync(path.join(folder, 'vitest.config.mjs'), 'export default { test: { include: ["sample.spec.ts"] } };\n');
  const cli = path.join(folder, '../node_modules/vitest/vitest.mjs');
  const run = spawnSync(process.execPath, [cli, 'run', '--root', folder, '--reporter=dot'], { cwd: folder, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } });
  return run.status === 0 ? [] : [`${run.stdout}\n${run.stderr}`];
}
