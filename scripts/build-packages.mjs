/**
 * `npm run build:packages`: writes the four packages a plugin in another repository uses into `dist-packages/`, each as
 * a folder and as the `.tgz` that `npm pack` makes of it. No registry, no network, no change to a source file.
 *
 *   node scripts/build-packages.mjs [--out <folder>] [--map]
 *
 * `--map` lists every import of Crew into Drey that no package serves. What is opened, and why: `scripts/packages/`.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writePackages } from './packages/build.mjs';
import { PACKAGES, ownerOf } from './packages/layout.mjs';
import { LEAVING } from './packages/reviewed.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** The npm that came with this Node: beside it on Windows, under `lib/` elsewhere. */
export function npmCliOf(node = process.execPath, exists = existsSync) {
  const tail = ['node_modules', 'npm', 'bin', 'npm-cli.js'];
  const dir = path.dirname(node);
  const beside = path.join(dir, ...tail);
  return exists(beside) ? beside : path.join(dir, '..', 'lib', ...tail);
}

/** Packs the folders below `outDir` with the npm of this Node; the archives land in `outDir`. */
export function packFolders(outDir, dirs = PACKAGES.map(({ dir }) => dir)) {
  for (const file of readdirSync(outDir)) if (file.endsWith('.tgz')) rmSync(path.join(outDir, file));
  const folders = dirs.map((dir) => `./${dir}`);
  const options = ['--offline', '--ignore-scripts', '--no-update-notifier', '--loglevel=error', '--json'];
  const run = spawnSync(process.execPath, [npmCliOf(), 'pack', ...folders, ...options], { cwd: outDir, encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`npm pack failed: ${run.stderr || run.error}`);
  return readdirSync(outDir).filter((file) => file.endsWith('.tgz')).sort();
}

function report({ plan, manifests }, archives, outDir, withMap) {
  for (const [at, { name, version, exports }] of manifests.entries()) {
    const archive = archives.find((file) => file.startsWith(name.replace('@', '').replace('/', '-') + '-'));
    const open = Object.keys(exports).filter((entry) => !entry.startsWith('./internal/'));
    const code = [...plan.code].filter((file) => ownerOf(file) === name).length;
    console.log(`${PACKAGES[at].name} ${version}: ${open.length} entries, ${Object.keys(exports).length - open.length} internal, ${code} modules, ${Math.round(statSync(path.join(outDir, archive)).size / 1024)} KB`);
  }
  for (const file of plan.unused) console.log(`no longer used, delete its line in scripts/packages/reviewed.mjs: ${file}`);
  for (const [file, why] of Object.entries(LEAVING)) if (plan.entries.has(file)) console.log(`expected to leave: ${file} (${why})`);
  const lost = plan.mapped.filter((site) => site.specifier === null);
  console.log(`imports of Crew: ${plan.mapped.length}, without an entry: ${lost.length} (${lost.filter((site) => !site.test).length} in product code)`);
  if (withMap) for (const site of lost) console.log(`  ${site.from}:${site.line} -> ${site.to}`);
}

function main(args) {
  const at = args.indexOf('--out');
  const outDir = at < 0 ? path.join(repoRoot, 'dist-packages') : path.resolve(args[at + 1]);
  const started = Date.now();
  const built = writePackages(repoRoot, outDir);
  report(built, packFolders(outDir), outDir, args.includes('--map'));
  console.log(`packages built in ${((Date.now() - started) / 1000).toFixed(1)} s: ${path.relative(repoRoot, outDir) || outDir}`);
  if (built.plan.unreviewed.length > 0) {
    console.error(`Crew imports files nobody has looked at. Import the barrel, or name them in scripts/packages/reviewed.mjs:\n  ${built.plan.unreviewed.join('\n  ')}`);
    process.exitCode = 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
