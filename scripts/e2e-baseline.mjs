#!/usr/bin/env node
/**
 * `node scripts/e2e-baseline.mjs <report.json> [--allow-stale] [--partial]` -- compares a Playwright JSON report
 * (`test-results/e2e-report.json`, written by every run) with `e2e/baseline.json`; the logic is in
 * `e2e-baseline-core.mjs`. Exit 1 on a new red or skipped test, and on a baseline entry that went stale (fixed,
 * unskipped, gone) unless `--allow-stale`. `--partial` is for a run of some files: tests absent from the report
 * are not missing.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareToBaseline, formatSummary, verdictOf } from './e2e-baseline-core.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const allowStale = args.includes('--allow-stale');
const partial = args.includes('--partial');
const reportPath = args.find((a) => !a.startsWith('--'));

if (!reportPath) {
  console.error('usage: node scripts/e2e-baseline.mjs <report.json> [--allow-stale] [--partial]');
  process.exit(2);
}
const reportFile = path.resolve(repoRoot, reportPath);
if (!existsSync(reportFile)) {
  console.error(`e2e baseline: no report at ${reportPath}; run Playwright first (npm run e2e:run)`);
  process.exit(2);
}

const report = JSON.parse(readFileSync(reportFile, 'utf8'));
const baseline = JSON.parse(readFileSync(path.join(repoRoot, 'e2e', 'baseline.json'), 'utf8'));
const result = compareToBaseline(report, baseline, { partial });
const verdict = verdictOf(result, { allowStale });
console.log(formatSummary(result, verdict, { partial, allowStale }));
process.exit(verdict.ok ? 0 : 1);
