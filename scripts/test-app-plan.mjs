/**
 * The rules behind `npm run test:app` (D-168): which Angular suite a spec belongs to, what one run of a suite is,
 * and what is refused. Pure -- no file access, no process. `test-app.mjs` hands it the checkout and the runner;
 * `test-app-plan.spec.mjs` pins it.
 */
import path from 'node:path';

/**
 * The Angular suites, in the order `npm run test:app` runs them, and the folder each one's specs live under --
 * its `sourceRoot` in angular.json: the unit-test builder discovers spec files under the sourceRoot only, so a
 * spec of a suite is under it, and `--include` takes its repo-relative path for every suite alike.
 */
export const SUITES = [
  { name: 'drey', folder: 'src/' },
  { name: 'service-window', folder: 'apps/service-window/src/' },
  { name: 'markdown-surface', folder: 'libs/markdown-surface/src/' },
  { name: 'cards', folder: 'libs/cards/src/' },
];

const USAGE = 'npm run test:app [-- <spec>...]';

/** The suite a repo-relative spec belongs to (`src/app/dock/dock-fold.spec.ts` is drey's); null under no suite's folder. */
export function suiteOf(spec, suites = SUITES) {
  return suites.find((suite) => spec.startsWith(suite.folder))?.name ?? null;
}

/**
 * One run per suite asked for, in the order of `SUITES`: the suite and the specs it runs, a spec named twice once.
 * No spec at all asks for every suite whole -- its `specs` are empty and it runs without `--include`.
 */
export function plan(specs, suites = SUITES) {
  const asked = [...new Set(specs)];
  return suites.map((suite) => ({
    suite: suite.name,
    specs: asked.filter((spec) => suiteOf(spec, suites) === suite.name),
  })).filter((run) => run.specs.length > 0 || asked.length === 0);
}

/** A spec path as typed -- relative, `./`, absolute, backslashes -- as a repo-relative path with `/`; null outside the checkout. */
export function specPath(arg, repoRoot) {
  const rel = path.relative(repoRoot, path.resolve(repoRoot, arg));
  const outside = rel === '' || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
  return outside ? null : rel.split(path.sep).join('/');
}

/**
 * Why `arg` cannot be run, as a sentence for the terminal; null when it is a spec of a suite. `isFile` says whether a
 * repo-relative path is a file of the checkout.
 */
export function problemOf(arg, repoRoot, isFile, suites = SUITES) {
  if (arg === '--include' || arg.startsWith('--include=')) {
    return (
      'test:app takes a spec, not --include: npm hands an option to the end of the whole script line, ' +
      'so it reached one suite only (D-168). The spec is all it needs: npm run test:app -- src/app/.../x.spec.ts'
    );
  }
  if (arg.startsWith('-')) {
    return `test:app takes spec paths, not options: ${arg}. Run: ${USAGE}`;
  }
  const rel = specPath(arg, repoRoot);
  if (rel === null || !isFile(rel)) {
    return `"${arg}" is not a file of this checkout. Run: ${USAGE}`;
  }
  if (!/\.spec\.ts$/.test(rel)) {
    return `"${arg}" is not a spec file (*.spec.ts). Run: ${USAGE}`;
  }
  if (suiteOf(rel, suites) === null) {
    return (
      `"${rel}" is under no Angular suite (${suites.map(({ folder }) => folder).join(', ')}). The specs under electron/, shared/, plugins/ and packages/ ` +
      'are the vitest suite: npm run test:plugin -- <id | path fragment>'
    );
  }
  return null;
}

/**
 * What `npm run test:app` does with its arguments, and the exit status. `isFile` says whether a repo-relative path is a
 * file of the checkout; `run` runs one `ng test` with the arguments given and answers its exit status; `say` and
 * `warn` take a line. `enter` waits for this run's turn in the test queue: arguments it refuses are told before that,
 * not after. Without a spec it runs the suites whole and stops at the first that fails, as the `&&`
 * chain of package.json did (D-168); with specs it runs each suite asked for and fails when one of them did.
 */
export async function runTestApp(args, { repoRoot, isFile, enter, run, say = () => {}, warn = () => {}, suites = SUITES }) {
  const specs = [];
  for (const arg of args) {
    const problem = problemOf(arg, repoRoot, isFile, suites);
    if (problem !== null) {
      warn(problem);
      return 1;
    }
    specs.push(specPath(arg, repoRoot));
  }
  await enter();
  const whole = args.length === 0;
  let failed = false;
  for (const { suite, specs: own } of plan(specs, suites)) {
    say(`test:app  ${suite}  ${own.length === 0 ? '(whole suite)' : own.join(' ')}`);
    const status = run([suite, '--watch=false', ...own.flatMap((spec) => ['--include', spec])]);
    if (status !== 0) {
      if (whole) return status ?? 1;
      failed = true;
    }
  }
  return failed ? 1 : 0;
}
