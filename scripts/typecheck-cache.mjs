/**
 * What `npm run typecheck` keeps between two runs of one checkout: for each project the build info tsc writes, in
 * `.check-cache/typecheck/`. tsc trusts it by content (it hashes every file of the program anew, those of
 * `node_modules` too, and holds the errors it found), so what is left to guard is the file itself:
 *
 * - The key is made of the compiler, the text of every tsconfig in the chain, and what is installed. Another key is
 *   another file.
 * - tsc never works on the kept file but on a copy of its own (`open`); a finished run puts its copy in place by
 *   renaming (`keep`). So two runs at once do not write into each other, and a killed one leaves the old state.
 * - The kept file starts with the hash of the rest. One that does not fit is not used.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const FORMAT = 'typecheck-cache-1';
const STALE_MS = 60 * 60 * 1000;
const sha = (...parts) => parts.reduce((hash, part) => hash.update(part).update('\0'), createHash('sha256')).digest('hex');
const textOf = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');
const slugOf = (project) => project.replace(/[^\w.-]+/g, '+').replace(/\.json$/, '');

/** The tsconfig and every one it extends, as absolute paths. */
export function configChain(ts, root, project) {
  const file = path.join(root, project);
  const parsed = ts.readConfigFile(file, ts.sys.readFile);
  const parents = [parsed.config?.extends ?? []].flat().filter((parent) => parent.startsWith('.'));
  return [file, ...parents.flatMap((parent) => configChain(ts, path.dirname(file), parent.endsWith('.json') ? parent : `${parent}.json`))];
}

function keyOf(ts, root, project) {
  const configs = configChain(ts, root, project).flatMap((file) => [path.relative(root, file), textOf(file)]);
  // `npm install` writes this file anew; the checkouts share one folder.
  return sha(FORMAT, ts.version, ...configs, textOf(path.join(root, 'package.json')), textOf(path.join(root, 'node_modules', '.package-lock.json'))).slice(0, 16);
}

/** The build info in a kept file, or null when it is not there or not whole. */
export function readKept(file) {
  const text = textOf(file);
  const cut = text.indexOf('\n');
  const body = text.slice(cut + 1);
  return cut > 0 && text.slice(0, cut) === sha(body) ? body : null;
}

/** tsc that crashed or was ended while it wrote leaves a part of the file. */
function isWhole(body) {
  try {
    return Array.isArray(JSON.parse(body).fileNames);
  } catch {
    return false;
  }
}

function sweep(folder, slug, kept) {
  for (const name of readdirSync(folder)) {
    const file = path.join(folder, name);
    const old = name.startsWith(`${slug}@`) && name !== path.basename(kept);
    try {
      if (old && (name.endsWith('.kept') || Date.now() - statSync(file).mtimeMs > STALE_MS)) rmSync(file, { force: true });
    } catch {
      // Another run of this checkout took it away or holds it.
    }
  }
}

/**
 * The cache of one project: `{ file, keep() }`. `file` is the run's own build info for tsc's
 * `--tsBuildInfoFile`; `keep` puts it in place of the kept one when it is whole, and takes it away.
 */
export function openCache({ ts, root, project, folder = path.join(root, '.check-cache', 'typecheck') }) {
  mkdirSync(folder, { recursive: true });
  const slug = slugOf(project);
  const kept = path.join(folder, `${slug}@${keyOf(ts, root, project)}.kept`);
  // In the same folder as before: the paths in a build info are relative to it.
  const file = path.join(folder, `${slug}@${process.pid}.tsbuildinfo`);
  const before = readKept(kept);
  if (before === null) rmSync(file, { force: true });
  else writeFileSync(file, before);
  const keep = () => {
    const body = textOf(file);
    if (isWhole(body)) {
      try {
        writeFileSync(`${file}.new`, `${sha(body)}\n${body}`);
        renameSync(`${file}.new`, kept);
      } catch {
        // A run beside this one is putting its own in place: as good as ours.
        rmSync(`${file}.new`, { force: true });
      }
    }
    rmSync(file, { force: true });
    sweep(folder, slug, kept);
  };
  return { file, keep };
}
