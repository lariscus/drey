/**
 * Skip guard (owner, 2026-12-18): tests went red or were switched off without anyone deciding it, and a count of
 * "skipped" hid picture producers and three `fixme`. Every spec file of the repo is scanned once for the ways of
 * switching a test off (`KINDS`); `skip-baseline.json` holds, per file, how many of each kind stand today. A file
 * may not have more than its baseline, a file that is not in the baseline may have none, and a baseline that
 * holds more than the tree has fails too, so the list only shrinks. `.only(` is never allowed, whatever the
 * baseline says. The runtime counterpart for Playwright results is `e2e/baseline.json` (`e2e-baseline.mjs`).
 *
 * Read: `.spec.ts`, `.spec.mjs`, `.spec.js` under `e2e/`, `src/`, `plugins/`, `packages/`,
 * `shared/`, `electron/`, `libs/`, `apps/`, `scripts/`; comment-only lines are not read. This file names the
 * patterns and is left out. A new skip is fixed or decided by the owner, never added to the baseline without his
 * word; `SKIP_BASELINE_WRITE=1 npm run test:plugin -- scripts/skip-guard` rewrites the file after a shrink and
 * refuses to when a count grew.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_FILE = path.join(repoRoot, 'scripts', 'skip-baseline.json');
const ROOTS = ['e2e', 'src', 'plugins', 'packages', 'shared', 'electron', 'libs', 'apps', 'scripts'];
const SKIP_DIRS = new Set(['node_modules', 'dist', 'dist-electron', 'dist-packages', 'dist-tools', 'test-results']);
const SELF = 'scripts/skip-guard.spec.mjs';

/** Kind name -> pattern; one match is one switched-off test or group. */
const KINDS = {
  'test.skip(': /\btest\.skip\(/g,
  'test.fixme(': /\btest\.fixme\(/g,
  'describe.skip': /\bdescribe\.skip\b/g,
  'describe.fixme': /\bdescribe\.fixme\b/g,
  'it.skip': /\bit\.skip\b/g,
  'it.todo': /\bit\.todo\b/g,
  '.skipIf(': /\.skipIf\(/g,
  '.runIf(': /\.runIf\(/g,
  'ctx.skip(': /\bctx\.skip\(/g,
  'xit(': /\bxit\(/g,
  'xdescribe(': /\bxdescribe\(/g,
  '.only(': /\.only\(/g,
};
const NEVER = '.only(';

/** Per kind, the matches in one source text; a line that is only a comment is not read. */
export function countKinds(text) {
  const code = text
    .split(/\r?\n/)
    .filter((line) => !/^\s*(\/\/|\*|\/\*)/.test(line))
    .join('\n');
  const counts = {};
  for (const [kind, pattern] of Object.entries(KINDS)) {
    const n = [...code.matchAll(pattern)].length;
    if (n > 0) counts[kind] = n;
  }
  return counts;
}

/** Every spec file under the roots, one walk, repo-relative with `/`. */
function specFiles(root = repoRoot) {
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name) && !entry.name.startsWith('.')) walk(path.join(dir, entry.name));
      } else if (/\.spec\.(ts|mjs|js)$/.test(entry.name)) {
        out.push(path.relative(root, path.join(dir, entry.name)).replaceAll('\\', '/'));
      }
    }
  };
  for (const folder of ROOTS.map((name) => path.join(root, name)).filter((name) => existsSync(name))) walk(folder);
  return out.filter((file) => file !== SELF);
}

const baseline = JSON.parse(readFileSync(BASELINE_FILE, 'utf8'));
const INITIALISING = process.env['SKIP_BASELINE_WRITE'] === 'init' && Object.keys(baseline).length === 0;
const found = {};
for (const file of specFiles()) {
  const counts = countKinds(readFileSync(path.join(repoRoot, file), 'utf8'));
  if (Object.keys(counts).length > 0) found[file] = counts;
}

describe('no test is switched off without a decision', () => {
  it('has no .only( anywhere, and none in the baseline', () => {
    const bad = Object.entries(found)
      .filter(([, counts]) => counts[NEVER])
      .map(([file, counts]) => `${file}: ${counts[NEVER]} x .only( -- remove it; a focused test silently switches off the rest of its file`);
    const inBaseline = Object.entries(baseline)
      .filter(([, counts]) => counts[NEVER] !== undefined)
      .map(([file]) => `${file}: .only( stands in scripts/skip-baseline.json -- it is never allowed there; delete the entry`);
    expect([...bad, ...inBaseline]).toEqual([]);
  });

  it('no file has more skips, fixmes or todos than its baseline, and no unlisted file has any', () => {
    const grew = [];
    for (const [file, counts] of Object.entries(found)) {
      for (const [kind, n] of Object.entries(counts)) {
        const allowed = baseline[file]?.[kind] ?? 0;
        if (kind !== NEVER && n > allowed) {
          grew.push(
            `${file}: ${n} x ${kind}, the baseline allows ${allowed} -- fix the test or remove the skip; if it must stay, ask the owner, and never add it to scripts/skip-baseline.json without his word`,
          );
        }
      }
    }
    expect(INITIALISING ? [] : grew).toEqual([]);
  });

  it('the baseline only shrinks: every count in it is still the file\'s count', () => {
    const stale = [];
    for (const [file, counts] of Object.entries(baseline)) {
      for (const [kind, n] of Object.entries(counts)) {
        const now = found[file]?.[kind] ?? 0;
        if (now !== n) stale.push(`${file}: ${kind} baseline ${n}, now ${now} -- lower it (SKIP_BASELINE_WRITE=1 npm run test:plugin -- scripts/skip-guard rewrites the file)`);
      }
    }
    const write = process.env['SKIP_BASELINE_WRITE'];
    if (write === '1' || (write === 'init' && Object.keys(baseline).length === 0)) {
      const grew = Object.entries(found).flatMap(([file, counts]) =>
        Object.entries(counts).filter(([kind, n]) => kind !== NEVER && n > (baseline[file]?.[kind] ?? 0)).map(([kind]) => `${file}: ${kind}`),
      );
      expect(write === 'init' ? [] : grew).toEqual([]);
      const next = {};
      for (const file of Object.keys(found).sort()) {
        const kept = Object.fromEntries(Object.entries(found[file]).filter(([kind]) => kind !== NEVER));
        if (Object.keys(kept).length > 0) next[file] = kept;
      }
      writeFileSync(BASELINE_FILE, `${JSON.stringify(next, null, 2)}\n`);
      return;
    }
    expect(stale).toEqual([]);
  });
});

describe('what the guard reads (countKinds)', () => {
  it('counts each way of switching a test off', () => {
    const text = [
      "test.skip(!ok, 'why');",
      "test.fixme(true, 'later');",
      "test.describe.skip('g', () => {});",
      "describe.fixme('g', () => {});",
      "it.skip('a', () => {}); it.todo('b');",
      "it.skipIf(win)('c', () => {}); describe.runIf(ci)('d', () => {});",
      'ctx.skip(); xit(); xdescribe();',
      "it.only('x', () => {});",
    ].join('\n');
    expect(countKinds(text)).toEqual({
      'test.skip(': 1,
      'test.fixme(': 1,
      'describe.skip': 1,
      'describe.fixme': 1,
      'it.skip': 1,
      'it.todo': 1,
      '.skipIf(': 1,
      '.runIf(': 1,
      'ctx.skip(': 1,
      'xit(': 1,
      'xdescribe(': 1,
      '.only(': 1,
    });
  });

  it('does not read a comment line or a look-alike name', () => {
    expect(countKinds('// test.skip(x)\n * it.skip\n/* it.todo */\nconst myit = skipIf(1); const t = latest.skipped(1);')).toEqual({});
  });

  it('works on Windows line ends', () => {
    expect(countKinds("test.skip(true);\r\nit('a', () => {});\r\ntest.skip(false);\r\n")).toEqual({ 'test.skip(': 2 });
  });
});
