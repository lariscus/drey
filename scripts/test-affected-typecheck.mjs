/**
 * Which Angular suites have their spec files typechecked by `npm run typecheck`
 * (req-1005). The unit-test builder typechecks the specs it compiles, so a
 * suite whose specs nothing else typechecks has to run when a type it reaches changed. A suite
 * whose specs `npm run typecheck` holds may be selected by what its specs load at runtime (the
 * value-only graph, type-only changes left out): a type break shows in the typecheck.
 *
 * Fail wide: a config that will not read, or a spec no config of the list holds, leaves the suite
 * on the type-inclusive graph.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { globToRegExp } from './test-affected-graph.mjs';

/** JSON with comments, as tsconfig files are, without them; a `/*` inside a string (`src/**` globs) stays. */
export function stripJsonComments(text) {
  return text.replace(/("(?:[^"\\]|\\.)*")|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (match, string) => string ?? '');
}

/**
 * `{ include, exclude, files }` of a tsconfig as repo-relative matchers, `extends` followed for what
 * the config itself leaves out. `readJson(repoRelativePath)` returns the parsed config.
 */
export function configScope(readJson, config) {
  const dir = path.posix.dirname(config);
  const json = readJson(config);
  const parent = typeof json.extends === 'string' && json.extends.startsWith('.') ? configScope(readJson, path.posix.join(dir, json.extends)) : null;
  const rooted = (list) => list.map((p) => globToRegExp(path.posix.normalize(path.posix.join(dir, p))));
  const files = json.files ? json.files.map((f) => path.posix.normalize(path.posix.join(dir, f))) : (parent?.files ?? []);
  const include = json.include ? rooted(json.include) : (parent?.include ?? (json.files ? [] : rooted(['**/*'])));
  const exclude = json.exclude ? rooted(json.exclude) : (parent?.exclude ?? []);
  return { include, exclude, files };
}

/** Whether a config's scope holds `file`. */
export function scopeHolds(scope, file) {
  if (scope.files.includes(file)) return true;
  return scope.include.some((re) => re.test(file)) && !scope.exclude.some((re) => re.test(file));
}

/** The names of the suites (`[{ name, specs }]`) every spec of which some config of `configs` holds. */
export function typecheckedSuites(suites, configs, readJson) {
  let scopes;
  try {
    scopes = configs.map((c) => configScope(readJson, c));
  } catch {
    return new Set();
  }
  return new Set(suites.filter((s) => s.specs.length > 0 && s.specs.every((spec) => scopes.some((sc) => scopeHolds(sc, spec)))).map((s) => s.name));
}

/** `typecheckedSuites` for the repo: the list of `npm run typecheck` and its tsconfig files. */
export function typecheckedSuitesInRepo(repoRoot, suites) {
  const read = (p) => JSON.parse(stripJsonComments(readFileSync(path.join(repoRoot, p), 'utf8')));
  try {
    return typecheckedSuites(suites, read('scripts/typecheck-projects.json'), read);
  } catch {
    return new Set();
  }
}
