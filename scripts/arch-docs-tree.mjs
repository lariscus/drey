/**
 * The files the architecture check reads: the pages under `docs/architecture/`, and whether a path exists,
 * compared letter for letter (Windows would accept the wrong case, the published tree does not).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

export const DOCS = 'docs/architecture';
export const ROOT_PAGE = `${DOCS}/README.md`;
/** Working material that is no page of the documentation. */
const NOT_PAGES = [`${DOCS}/audit/`];
const SKIPPED_DIRS = new Set(['node_modules', '.git', '.tools', 'dist', 'dist-electron', 'dist-packages', 'dist-tools']);

export function treeOf(root) {
  const listings = new Map();
  const list = (dir) => {
    if (!listings.has(dir)) {
      let entries = [];
      try {
        entries = readdirSync(path.join(root, dir), { withFileTypes: true });
      } catch (error) {
        if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
      }
      listings.set(dir, new Map(entries.map((e) => [e.name, e.isDirectory()])));
    }
    return listings.get(dir);
  };
  const isDir = (rel) => {
    const parts = rel.split('/').filter((p) => p && p !== '.');
    return parts.every((part, i) => list(parts.slice(0, i).join('/')).get(part) === true);
  };
  const isFile = (rel) => {
    const dir = path.posix.dirname(rel);
    return (dir === '.' || isDir(dir)) && list(dir === '.' ? '' : dir).get(path.posix.basename(rel)) === false;
  };
  /** Every file below a folder. */
  const below = (dir) =>
    [...list(dir.replace(/\/$/, ''))].flatMap(([name, folder]) => {
      const rel = `${dir.replace(/\/$/, '')}/${name}`;
      if (!folder) return [rel];
      return SKIPPED_DIRS.has(name) ? [] : below(rel);
    });
  /** The files an entry names: the file itself, the files of a `*` name, everything below a folder; [] when none. */
  const filesOf = (entry) => {
    if (entry.endsWith('/')) return isDir(entry) ? below(entry) : [];
    if (!entry.includes('*')) return isFile(entry) ? [entry] : [];
    const dir = path.posix.dirname(entry);
    if (!isDir(dir)) return [];
    const name = globRegExp(path.posix.basename(entry));
    return [...list(dir)].filter(([file, folder]) => !folder && name.test(file)).map(([file]) => `${dir}/${file}`);
  };
  const read = (rel) => readFileSync(path.join(root, rel), 'utf8');
  const exists = (rel) => isFile(rel) || isDir(rel);
  return { root, read, exists, isFile, filesOf };
}

export const globRegExp = (glob) => new RegExp(`^${glob.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*')}$`);

/** The pages of the documentation, sorted. */
export function pageNames(root) {
  try {
    if (!statSync(path.join(root, DOCS)).isDirectory()) return [];
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  return treeOf(root)
    .filesOf(`${DOCS}/`)
    .filter((f) => f.endsWith('.md') && !NOT_PAGES.some((dir) => f.startsWith(dir)))
    .sort();
}
