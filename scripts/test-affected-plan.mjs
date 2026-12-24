/**
 * The selection logic of `npm run test:affected` (req-354) as a pure
 * function: changed paths in, a plan out -- no git, no spawn, no disk. The
 * runner (`test-affected.mjs`) feeds it the real repo through `ctx`; the
 * spec feeds it fakes.
 *
 * The rule the plan implements: always the typecheck and the cycle check
 * (cheap guards against breaking a module the change did not touch); lint
 * on the changed `.ts` files and the direct importers of a promise-shaped
 * change; the out-of-Angular
 * vitest suite by dependency (`vitest related`) plus the specs the module
 * graph cannot see; the Angular suites whose import closure reaches a
 * changed path. Anything that is machinery, or a file kind the graphs are
 * blind to, falls back to the full suite -- the fallbacks are the point.
 *
 * `ctx`:
 *   importersOf(file)          files that import `file` (one level)
 *   promiseShapedChange(file)  whether the diff of `file` touches a promise token (lint importers)
 *   angularSuitesFor(file)     suite names whose closure reaches `file` (a typechecked suite's: value-only)
 *   typecheckedSuites          Set of the suites whose specs `npm run typecheck` holds
 *   angularSuiteNames          every suite name
 *   treeReaders                specs that read the repo tree from disk
 *   mentions(basename)         specs whose text names that file
 *   catalogNamers(file)        for a changed string catalog, the files naming a changed key; null: as before
 *   runtimeUnchanged(file)     whether a changed module emits the same JavaScript as at the base
 *   deleted                    Set of changed paths that no longer exist
 *   optIn(paths, reachable)    whether the specs that do not run every time run with it (`opt-in-specs.mjs`):
 *                              of the changed paths, and of what they stand for; the vitest step carries the answer
 */

/** Files whose change alters how everything is built, linted or run. */
const MACHINERY = [
  /^package(-lock)?\.json$/,
  /^angular\.json$/,
  /^vitest[^/]*$/,
  /^eslint[^/]*$/,
  /^(env|dev)\.ps1$/,
  /(^|\/)tsconfig[^/]*\.json$/,
  /^scripts\//,
  /^\.tools\//,
];

/** File kinds vitest's module graph cannot trace to the spec that depends on them. */
const GRAPH_BLIND = [/(^|\/)plugin\.json$/, /(^|\/)generated(\/|\.)/, /\.generated\./];

const LINT_ROOTS = /^(electron|shared|src|apps|libs|plugins|packages)\//;
const VITEST_ROOTS = /^(electron|shared|plugins|packages|e2e\/fixtures)\//;
const CODE_ROOTS = /^(electron|shared|src|apps|libs|plugins|packages|e2e\/fixtures)\//;
const LINT_CAP = 300;

const basename = (p) => p.slice(p.lastIndexOf('/') + 1);
const first = (list, n = 3) => `${list.slice(0, n).join(', ')}${list.length > n ? `, +${list.length - n} more` : ''}`;

/**
 * Lint: the changed `.ts` files, plus the direct importers of those whose diff touches a promise
 * token (`ctx.promiseShapedChange`; absent, every file counts): the only rules that read another
 * file's types are `no-floating-promises` and `no-misused-promises`, and an unchanged caller can
 * newly trip them only when a callee's promise-ness changed. Everything else is per file.
 */
function lintStep(alive, machinery, ctx) {
  if (machinery.length) return { id: 'lint', files: 'all', reason: `machinery changed (${first(machinery)})` };
  const lintable = alive.filter((p) => p.endsWith('.ts') && LINT_ROOTS.test(p));
  const set = new Set(lintable);
  const promiseShaped = lintable.filter((file) => ctx.promiseShapedChange?.(file) ?? true);
  for (const file of promiseShaped) for (const importer of ctx.importersOf(file)) set.add(importer);
  const files = [...set].filter((p) => !ctx.deleted.has(p)).sort();
  if (files.length > LINT_CAP) return { id: 'lint', files: 'all', reason: `${files.length} files with importers exceeds ${LINT_CAP}` };
  if (!files.length) return null;
  return {
    id: 'lint',
    files,
    reason: `${lintable.length} changed .ts + ${files.length - lintable.length} direct importers of the ${promiseShaped.length} whose diff touches a promise`,
  };
}

/**
 * What a changed path stands for when the question is which specs load it: nothing for a module whose
 * emitted JavaScript is unchanged (`ctx.runtimeUnchanged`: only its types changed, and the typecheck
 * holds those) unless `typesCount` (a suite whose specs nothing else typechecks); the files naming a
 * changed key of a string catalog (`ctx.catalogNamers`, `test-affected-catalog.mjs`); itself when
 * neither rule can tell.
 */
function runtimeStandIns(p, ctx, typesCount = false) {
  if (!typesCount && ctx.runtimeUnchanged?.(p)) return [];
  const namers = ctx.catalogNamers?.(p);
  return Array.isArray(namers) ? namers : [p];
}

const isCode = (p) => CODE_ROOTS.test(p) || /^(templates|public)\//.test(p);

/** The out-of-Angular suite: `vitest related` on what the change stands for, plus the specs the graph cannot see. */
function vitestStep(paths, alive, machinery, ctx) {
  const blind = paths.filter((p) => GRAPH_BLIND.some((re) => re.test(p)));
  if (machinery.length) return { id: 'vitest', mode: 'full', reason: `machinery changed (${first(machinery)})` };
  if (blind.length) return { id: 'vitest', mode: 'full', reason: `graph-blind file changed (${first(blind)})` };
  const changedCode = alive.filter(isCode);
  if (!changedCode.length) return null;
  const related = [...new Set(changedCode.flatMap((p) => runtimeStandIns(p, ctx)))];
  const extra = new Set(ctx.treeReaders);
  for (const p of changedCode.filter((x) => !x.endsWith('.ts'))) for (const spec of ctx.mentions(basename(p))) extra.add(spec);
  const standIns = changedCode.filter((p) => Array.isArray(ctx.catalogNamers?.(p)));
  const typeOnly = changedCode.filter((p) => ctx.runtimeUnchanged?.(p));
  const narrowed = `${typeOnly.length ? `; ${typeOnly.length} type-only (same emit) left out` : ''}${standIns.length ? `; ${first(standIns, 2)} by the files naming a changed key` : ''}`;
  return {
    id: 'vitest',
    mode: 'related',
    files: [...related, ...[...extra].sort()],
    reason: `vitest related on ${related.length} file(s) for ${changedCode.length} changed${narrowed} + ${extra.size} disk-reading/mentioning spec(s)`,
    runtime: related,
  };
}

/** The Angular suites a change reaches, with the first path that reached each. */
function angularSteps(alive, machinery, ctx) {
  const suiteReasons = new Map();
  if (machinery.length) {
    for (const name of ctx.angularSuiteNames) suiteReasons.set(name, `machinery changed (${first(machinery)})`);
  }
  // A suite whose specs the typecheck holds is asked about runtime stand-ins (a type-only change left
  // out; its reach is the value-only graph); any other suite about every type a change touches.
  const checked = (name) => ctx.typecheckedSuites?.has(name) ?? false;
  for (const p of machinery.length ? [] : alive) {
    for (const typesCount of [true, false]) {
      for (const standIn of runtimeStandIns(p, ctx, typesCount)) {
        const via = standIn === p ? `reaches ${p}` : `reaches ${standIn} (names a changed key of ${p})`;
        for (const name of ctx.angularSuitesFor(standIn)) if (checked(name) !== typesCount && !suiteReasons.has(name)) suiteReasons.set(name, via);
      }
    }
  }
  return ctx.angularSuiteNames.filter((name) => suiteReasons.has(name)).map((name) => ({ id: `angular:${name}`, suite: name, reason: suiteReasons.get(name) }));
}

export function planAffected(changed, ctx) {
  const paths = [...new Set(changed)];
  const alive = paths.filter((p) => !ctx.deleted.has(p));
  const machinery = paths.filter((p) => MACHINERY.some((re) => re.test(p)));
  const steps = [];

  steps.push({ id: 'typecheck', reason: 'always: guards modules the change did not touch' });
  steps.push({ id: 'cycles', reason: 'always: import cycles are global' });
  const lint = lintStep(alive, machinery, ctx);
  if (lint) steps.push(lint);
  const vitest = vitestStep(paths, alive, machinery, ctx);
  if (vitest) steps.push(vitest);
  steps.push(...angularSteps(alive, machinery, ctx));

  if (vitest) {
    const reachable = vitest.runtime ?? paths;
    delete vitest.runtime;
    vitest.optIn = ctx.optIn?.(paths, reachable) ?? null;
  }
  return { steps, machinery: machinery.length > 0 };
}
