/**
 * What a changed file's diff says, for the narrowing rules of `npm run test:affected`
 * (req-1005). Each rule answers "this change cannot matter there"
 * only when it can tell; whenever it cannot (no diff, no base text, a parse failure) it
 * answers the way that keeps today's wider selection.
 *
 * `gitFn(...args)` is git's stdout or null (`changed-files.mjs` `git`, bound to a repo);
 * the specs hand in fakes.
 */

/** A token a change to a file's promise-ness shows in: a return type, an async function, a call's handling. */
export const PROMISE_TOKEN = /\bPromise\b|\bPromiseLike\b|\basync\b|\bawait\b|\.then\(/;

/** The added and removed lines of a unified diff, without its `---` / `+++` headers. */
export function diffBodyLines(diff) {
  return diff.split('\n').filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---) /.test(l));
}

/** Whether a unified diff touches a promise-shaped token on an added or removed line. */
export function diffTouchesPromise(diff) {
  return diffBodyLines(diff).some((l) => PROMISE_TOKEN.test(l));
}

/** Whether `file` existed at `base`. */
export function existedAt(gitFn, base, file) {
  return gitFn('cat-file', '-e', `${base}:${file}`) !== null;
}

/**
 * Whether the change of `file` since `base` can alter its promise-ness for an importer, and so newly
 * trip `no-floating-promises` / `no-misused-promises` in an unchanged caller: its diff touches a
 * promise token. A file new since the base has no unchanged importer (an importer had to change to
 * import it); an unreadable diff counts as touching.
 */
export function promiseShapedChange(gitFn, base, file) {
  if (!existedAt(gitFn, base, file)) return false;
  const diff = gitFn('diff', '-U0', base, '--', file);
  return diff === null ? true : diffTouchesPromise(diff);
}

/**
 * The JavaScript a TypeScript text compiles to on its own (`ts.transpileModule`, comments removed),
 * with `verbatimModuleSyntax` on or off: on keeps every import not marked `type`, as vite does under
 * that flag; off drops the unused ones, as esbuild does without it.
 */
export function emitOf(ts, text, verbatimModuleSyntax) {
  const compilerOptions = {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    removeComments: true,
    preserveConstEnums: true,
    verbatimModuleSyntax,
  };
  return ts.transpileModule(text, { compilerOptions, reportDiagnostics: false }).outputText;
}

/** Whether two texts compile to the same JavaScript under both import settings: only types and comments differ. */
export function emitEquivalent(ts, before, after) {
  return [true, false].every((verbatim) => emitOf(ts, before, verbatim) === emitOf(ts, after, verbatim));
}

/**
 * Whether the change of `file` since `base` leaves its runtime as it was: a `.ts` module (not a spec)
 * that existed at the base, exists now, and emits the same JavaScript (line ends aside: git hands
 * the base text with LF, a Windows checkout has CRLF). Then no spec can behave
 * differently through it; only its types changed, and `npm run typecheck` holds those. `ts` is
 * the typescript module, or a function that loads it; any failure answers false (a runtime change).
 */
export function runtimeUnchanged({ ts, gitFn, base, file, readText }) {
  if (!file.endsWith('.ts') || /\.spec\.ts$/.test(file)) return false;
  try {
    const before = gitFn('show', `${base}:${file}`);
    const after = readText(file);
    if (before === null || after === null) return false;
    const lf = (t) => t.replace(/\r\n/g, '\n');
    return emitEquivalent(typeof ts === 'function' ? ts() : ts, lf(before), lf(after));
  } catch {
    return false;
  }
}
