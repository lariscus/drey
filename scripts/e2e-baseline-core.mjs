/**
 * The e2e result baseline, pure (owner, 2026-12-18): a Playwright JSON report and `e2e/baseline.json` in, a
 * comparison and a verdict out -- no disk, no process. `e2e-baseline.mjs` reads the files and prints; the spec
 * beside this file feeds fakes.
 *
 * A test is identified by its spec file (forward slashes, relative to `e2e/`) and its full title path, the
 * describe titles and the test title joined by ` › ` -- never by line number. The key is built by one function
 * (`testKey`) for the report and for the seed, so the two cannot drift apart.
 *
 * Baseline lists: `red` (known failing), `skipped` (known skipped, with the reason), `unsteady` (red or green
 * without failing the verdict). A list only shrinks: a baseline test that now passes, a skipped one that now
 * runs, or one that no longer exists is *stale* and fails the verdict, until it is removed from the file.
 */

export const TITLE_SEPARATOR = ' › ';

/** `<file>:<title path>`, the file with forward slashes. */
export function testKey(file, titles) {
  return `${String(file).replaceAll('\\', '/')}:${titles.join(TITLE_SEPARATOR)}`;
}

/** One outcome per test: `red`, `skipped`, `flaky` (green on a retry) or `passed`. */
function outcomeOf(test) {
  const status = test.status ?? (test.results?.length ? test.results.at(-1).status : 'skipped');
  if (status === 'unexpected') return 'red';
  if (status === 'flaky') return 'flaky';
  if (status === 'skipped') return 'skipped';
  if (status === 'expected') return 'passed';
  if (status === 'failed' || status === 'timedOut' || status === 'interrupted') return 'red';
  return status === 'passed' ? 'passed' : 'skipped';
}

/** The worst of two outcomes for one key (a test that runs in two projects counts as its worst result). */
function worse(a, b) {
  const order = ['red', 'skipped', 'flaky', 'passed'];
  return order.indexOf(a) <= order.indexOf(b) ? a : b;
}

/** `Map<key, outcome>` of every test in a Playwright JSON report. The top suite of a file carries the file's name, not a title. */
export function collectOutcomes(report) {
  const outcomes = new Map();
  const walk = (suite, titles, isFileLevel) => {
    const path = isFileLevel || !suite.title ? titles : [...titles, suite.title];
    for (const spec of suite.specs ?? []) {
      const key = testKey(spec.file ?? suite.file, [...path, spec.title]);
      for (const test of spec.tests ?? []) {
        const outcome = outcomeOf(test);
        outcomes.set(key, outcomes.has(key) ? worse(outcomes.get(key), outcome) : outcome);
      }
    }
    for (const child of suite.suites ?? []) walk(child, path, false);
  };
  for (const fileSuite of report.suites ?? []) walk(fileSuite, [], true);
  return outcomes;
}

const keysOf = (list) => (list ?? []).map((entry) => entry.test);
const whyOf = (list) => new Map((list ?? []).map((entry) => [entry.test, entry.why ?? '']));

/**
 * `{ counts, newRed, newSkipped, fixed, unskipped, missing, flaky, unsteady }`; each list holds `{ test, why }`
 * (`why` empty for what the baseline does not know). `partial`: tests absent from the report are not missing.
 */
export function compareToBaseline(report, baseline, { partial = false } = {}) {
  const outcomes = collectOutcomes(report);
  const red = whyOf(baseline.red);
  const skipped = whyOf(baseline.skipped);
  const unsteady = whyOf(baseline.unsteady);
  const entry = (test) => ({ test, why: red.get(test) ?? skipped.get(test) ?? unsteady.get(test) ?? '' });
  const result = { counts: { passed: 0, red: 0, skipped: 0, flaky: 0 }, newRed: [], newSkipped: [], fixed: [], unskipped: [], missing: [], flaky: [], unsteady: [] };
  for (const [test, outcome] of outcomes) {
    result.counts[outcome === 'flaky' ? 'flaky' : outcome] += 1;
    if (outcome === 'flaky') result.flaky.push(entry(test));
    if (unsteady.has(test)) {
      if (outcome === 'red' || outcome === 'skipped') result.unsteady.push({ ...entry(test), outcome });
      continue;
    }
    const green = outcome === 'passed' || outcome === 'flaky';
    if (outcome === 'red' && !red.has(test)) result.newRed.push(entry(test));
    if (outcome === 'skipped' && !skipped.has(test)) result.newSkipped.push(entry(test));
    if (green && red.has(test)) result.fixed.push(entry(test));
    if (green && skipped.has(test)) result.unskipped.push(entry(test));
  }
  if (!partial) {
    for (const test of [...keysOf(baseline.red), ...keysOf(baseline.skipped), ...keysOf(baseline.unsteady)]) {
      if (!outcomes.has(test)) result.missing.push(entry(test));
    }
  }
  return result;
}

/** `{ ok, problems }`: new red or skipped always fails; stale entries fail unless `allowStale`. */
export function verdictOf(result, { allowStale = false } = {}) {
  const problems = [];
  if (result.newRed.length) problems.push(`${result.newRed.length} new red test(s)`);
  if (result.newSkipped.length) problems.push(`${result.newSkipped.length} new skipped test(s)`);
  const stale = result.fixed.length + result.unskipped.length + result.missing.length;
  if (stale && !allowStale) problems.push(`${stale} baseline entr${stale === 1 ? 'y' : 'ies'} to remove`);
  return { ok: problems.length === 0, problems };
}

/** The printed summary: counts first, then each list one test per line. Stable: sorted by key. */
export function formatSummary(result, verdict, { partial = false, allowStale = false } = {}) {
  const lines = [];
  const { counts } = result;
  lines.push(`e2e baseline: ${counts.passed} passed, ${counts.red} red, ${counts.skipped} skipped, ${counts.flaky} flaky (green on retry)${partial ? ' [partial run]' : ''}`);
  const section = (title, list, withWhy) => {
    if (!list.length) return;
    lines.push('', `${title} (${list.length})`);
    for (const item of [...list].sort((a, b) => (a.test < b.test ? -1 : 1))) {
      lines.push(`  ${item.test}${withWhy && item.why ? `  [${item.why}]` : ''}${item.outcome ? `  -> ${item.outcome}` : ''}`);
    }
  };
  section('NEW RED: fix it, or ask the owner to decide; never add it to the baseline', result.newRed, false);
  section('NEW SKIPPED: fix it, or ask the owner to decide; never add it to the baseline', result.newSkipped, false);
  const stale = allowStale ? 'stale baseline entry (allowed by --allow-stale)' : 'remove these from e2e/baseline.json';
  section(`FIXED, now green: ${stale}`, result.fixed, true);
  section(`UNSKIPPED, now runs: ${stale}`, result.unskipped, true);
  section(`MISSING, the test no longer exists: ${stale}`, result.missing, true);
  section('UNSTEADY and not green this run (does not fail)', result.unsteady, true);
  section('FLAKY, green only on a retry (does not fail)', result.flaky, true);
  lines.push('', verdict.ok ? 'e2e baseline: ok' : `e2e baseline: FAILED, ${verdict.problems.join('; ')}`);
  return lines.join('\n');
}
