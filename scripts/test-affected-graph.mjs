/**
 * The static import graph behind `npm run test:affected` (req-354). A cheap
 * regex scan -- no TypeScript program -- of every `.ts` under the repo's
 * source roots: relative imports, the two tsconfig path aliases
 * (`@mission-ui/*`, `@markdown-surface/*`), side-effect imports, `export …
 * from` and literal dynamic `import('…')`. Bare package specifiers are not
 * repo files and are dropped. Type-only imports count: the selection is
 * about what a change *can* affect, so it over-approximates on purpose.
 * Beside it the graph keeps a value-only twin (`graph.value`): the same
 * edges without `import type … from` and `export type { … } from`, which
 * vite and esbuild drop -- what a module loads at runtime, still an upper
 * bound (an import used only as a type without the keyword stays).
 *
 * Used for two questions the vitest module graph cannot answer: which
 * Angular suites reach a changed path (the unit-test builder has no
 * selection of its own) and which files import a changed file (the lint
 * set, because `no-floating-promises` reads the types of callees).
 */
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';

export const SOURCE_ROOTS = ['apps', 'libs', 'electron', 'shared', 'plugins', 'packages', 'src', 'test-support'];

/** tsconfig.json `paths`, flattened: specifier prefix -> repo folder. */
export function readAliases(repoRoot) {
  const text = readFileSync(path.join(repoRoot, 'tsconfig.json'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  const paths = JSON.parse(text).compilerOptions?.paths ?? {};
  const aliases = [];
  for (const [key, targets] of Object.entries(paths)) {
    aliases.push({ prefix: key.replace(/\*$/, ''), target: targets[0].replace(/\*$/, '').replace(/^\.\//, '') });
  }
  return aliases;
}

function walk(dir, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
}

/** All files under the source roots, repo-relative with `/`. */
export function listSourceFiles(repoRoot, roots = SOURCE_ROOTS) {
  const abs = [];
  for (const root of roots) {
    const dir = path.join(repoRoot, root);
    if (existsSync(dir)) walk(dir, abs);
  }
  return abs.map((f) => path.relative(repoRoot, f).replaceAll('\\', '/'));
}

const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+|\brequire\s*\(\s*)(['"])([^'"\n]+)\1/g;

/** The specifiers one source text imports (comments are not stripped: over-approximation). */
export function specifiersOf(text) {
  const out = [];
  for (const match of text.matchAll(SPECIFIER)) out.push(match[2]);
  return out;
}

/** Resolves one specifier from `fromFile` to a repo file in `fileSet`, or null. */
export function resolveSpecifier(specifier, fromFile, fileSet, aliases) {
  let base = null;
  if (specifier.startsWith('.')) {
    base = path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), specifier));
  } else {
    const alias = aliases.find((a) => specifier.startsWith(a.prefix));
    if (alias) base = path.posix.normalize(alias.target + specifier.slice(alias.prefix.length));
  }
  if (base === null) return null;
  const candidates = [base, `${base}.ts`, `${base}/index.ts`, base.replace(/\.js$/, '.ts')];
  return candidates.find((c) => fileSet.has(c)) ?? null;
}

/** `import type … from '…'` and `export type { … } from '…'`: edges vite and esbuild never load. */
const TYPE_ONLY_STATEMENT = /^[ \t]*(?:import\s+type\s[^;'"]*?\bfrom\s*|export\s+type\s*\{[^}]*\}\s*from\s*)(['"])[^'"\n]+\1;?/gm;

/** The text without its type-only import and re-export statements (the value-only graph reads this). */
export function stripTypeOnly(text) {
  return text.replace(TYPE_ONLY_STATEMENT, '');
}

/** `{ files, imports, importersOf(file), reachFrom(entries) }` over a `Map` file -> Set of imported files. */
export function graphOf(files, imports) {
  const importers = new Map();
  for (const [file, targets] of imports) {
    for (const target of targets) {
      if (!importers.has(target)) importers.set(target, new Set());
      importers.get(target).add(file);
    }
  }
  return {
    files,
    imports,
    importersOf: (file) => [...(importers.get(file) ?? [])],
    /** Every file transitively imported from `entries` (entries included). */
    reachFrom(entries) {
      const seen = new Set(entries);
      const queue = [...entries];
      while (queue.length) {
        for (const next of imports.get(queue.pop()) ?? []) {
          if (!seen.has(next)) {
            seen.add(next);
            queue.push(next);
          }
        }
      }
      return seen;
    },
  };
}

function resolvedTargets(text, file, fileSet, aliases) {
  const targets = new Set();
  for (const spec of specifiersOf(text)) {
    const resolved = resolveSpecifier(spec, file, fileSet, aliases);
    if (resolved && resolved !== file) targets.add(resolved);
  }
  return targets;
}

/**
 * The graph over the source roots (or `roots`: the e2e gate adds `e2e`), type-only edges included,
 * with `value`: the same graph without them.
 */
export function buildImportGraph(repoRoot, roots = SOURCE_ROOTS) {
  const files = listSourceFiles(repoRoot, roots);
  const fileSet = new Set(files);
  const aliases = readAliases(repoRoot);
  const imports = new Map();
  const valueImports = new Map();
  for (const file of files) {
    if (!file.endsWith('.ts')) continue;
    const text = readFileSync(path.join(repoRoot, file), 'utf8');
    imports.set(file, resolvedTargets(text, file, fileSet, aliases));
    valueImports.set(file, resolvedTargets(stripTypeOnly(text), file, fileSet, aliases));
  }
  return { ...graphOf(files, imports), value: graphOf(files, valueImports) };
}

/** A glob with `**`, `*` and no braces, as angular.json's `include` uses, as a RegExp. */
export function globToRegExp(glob) {
  const source = glob
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\//g, '\u0000')
    .replace(/\*\*/g, '\u0001')
    .replace(/\*/g, '[^/]*')
    .replaceAll('\u0000', '(?:.*/)?')
    .replaceAll('\u0001', '.*');
  return new RegExp(`^${source}$`);
}

/**
 * The spec files of one `test` target as the unit-test builder discovers them
 * (`@angular/build` `test-discovery.js`): every include pattern is globbed with
 * the project's sourceRoot as its cwd, after a leading `<sourceRoot>/` is cut
 * off. A pattern outside the sourceRoot (drey's `plugins/` spec glob) finds
 * nothing there; a pattern without a glob is a folder or file, taken as a folder.
 */
export function angularSpecMatchers(project, include = ['**/*.spec.ts']) {
  const root = (project.root ?? '').replace(/\/$/, '');
  const sourceRoot = (project.sourceRoot ?? (root ? `${root}/src` : 'src')).replace(/\/$/, '');
  return include.map((pattern) => {
    const relative = pattern.startsWith(`${sourceRoot}/`) ? pattern.slice(sourceRoot.length + 1) : pattern;
    const glob = /[*?[{]/.test(relative) ? relative : `${relative.replace(/\/$/, '')}/**/*.spec.ts`;
    return globToRegExp(`${sourceRoot}/${glob}`);
  });
}

/**
 * The Angular test suites of an angular.json `workspace`: for every project
 * with a `test` target, its spec files (`angularSpecMatchers`) and the build
 * target's global styles, which the unit-test builder pulls in. Returns
 * `[{ name, specs, extraRoots }]`.
 */
export function angularSuitesOf(workspace, files) {
  const suites = [];
  for (const [name, project] of Object.entries(workspace.projects)) {
    const test = project.architect?.test;
    if (!test) continue;
    const patterns = angularSpecMatchers(project, test.options?.include);
    const specs = files.filter((f) => f.endsWith('.spec.ts') && patterns.some((re) => re.test(f)));
    const [buildProject, , buildConfig] = (test.options?.buildTarget ?? `${name}:build`).split(':');
    const build = workspace.projects[buildProject]?.architect?.build;
    const styles = [...(build?.options?.styles ?? []), ...(build?.configurations?.[buildConfig]?.styles ?? [])];
    suites.push({ name, specs, extraRoots: styles.filter((s) => typeof s === 'string') });
  }
  return suites;
}

/** The Angular test suites of the repo's angular.json (`angularSuitesOf`). */
export function readAngularSuites(repoRoot, files) {
  return angularSuitesOf(JSON.parse(readFileSync(path.join(repoRoot, 'angular.json'), 'utf8')), files);
}

/** The file kinds a component loads from its own folder without an import: templates, styles, icons, data. */
export const COMPONENT_ASSET = /\.(html|css|scss|svg|json)$/;

/**
 * Whether `p` is a file the reach set contains, or a component asset in a folder it contains
 * (templates and styles live beside their component). A doc beside it (`README.md`) is not.
 */
export function reachCovers(reach, dirs, p) {
  return reach.has(p) || (COMPONENT_ASSET.test(p) && dirs.has(path.posix.dirname(p)));
}

/** A quoted path that starts in a source root and has a slash; a bare word (`'electron'`) is a module name. */
const ROOT_PATH = new RegExp(`(['"\`])((?:${SOURCE_ROOTS.join('|')})/[\\w./-]*)\\1`, 'g');

/** Whether the text names a file or folder that is really in the repo (a temp repo's `src/a.ts` is not). */
function namesRepoPath(repoRoot, text) {
  return [...text.matchAll(ROOT_PATH)].some((match) => existsSync(path.join(repoRoot, match[2])));
}

/** The guards of the look, and who takes their readers: they read the tree through `files.ts` and `colours.ts`. */
const LOOK_GUARD = /^test-support\/look\//;
const LOOK_READERS = /from '[./]*test-support\/look\/(?:colours|files)'/;

/**
 * Specs that read the repo tree from disk (guard specs): they see changes the module graph cannot.
 * A reader locates itself (`import.meta`, `__dirname`, the working directory) or names a path of the
 * repo relative to the working directory (`'src/styles.css'`, `'libs/mission-ui/'`; D-261, D-196).
 * Never one that does not run every time (`isOptIn`, `opt-in-specs.mjs`): it says itself which change it runs for,
 * and would cost half a minute with every row.
 */
export function findTreeReaders(repoRoot, files, isOptIn = () => false) {
  const readers = [];
  for (const file of files) {
    if (!/\.spec\.(ts|mjs)$/.test(file) || /^(src|apps|libs)\//.test(file) || isOptIn(file)) continue;
    const text = readFileSync(path.join(repoRoot, file), 'utf8');
    const locates = /import\.meta\.(dirname|url)|__dirname|process\.cwd\(\)/.test(text);
    const reads = /readFileSync|readdirSync|readFile\(|readdir\(|statSync|existsSync|globSync/.test(text);
    if (LOOK_GUARD.test(file) || LOOK_READERS.test(text) || (reads && (locates || namesRepoPath(repoRoot, text)))) readers.push(file);
  }
  return readers;
}

/** Specs whose text mentions `name` (a file basename): a fixture or catalog read by name. */
export function findMentions(repoRoot, files, name) {
  return files.filter(
    (f) => /\.spec\.(ts|mjs)$/.test(f) && !/^(src|apps|libs)\//.test(f) && readFileSync(path.join(repoRoot, f), 'utf8').includes(name),
  );
}

export function isFile(p) {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}
