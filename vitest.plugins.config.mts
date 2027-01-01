/**
 * The out-of-Angular spec runner. `ng test` (the Angular `unit-test`
 * builder) constructs its own vitest config rooted at `src/` and silently
 * ignores every other spec entry in angular.json — these specs never ran
 * there. They are pure TypeScript with fake/injected APIs (no Angular, no
 * DOM, no Electron runtime), so they run here under plain Node against the
 * sources in `plugins/`, `electron/` and `shared/`.
 *
 * Run via `npm run test:plugins` (or directly:
 * `node node_modules/vitest/vitest.mjs run --config vitest.plugins.config.mts`).
 */
import { availableParallelism } from 'node:os';
import { configDefaults, defineConfig } from 'vitest/config';
import { builtReaders } from './scripts/code-readers.mjs';
import { UNIT_TIME_MS } from './test-support/unit-time.mts';

/**
 * Worker cap. vitest's default is one worker per core; on a 32-core box
 * that is 32 files at once, a good share of them spawning real git / dk
 * processes (Windows process creation is the scarce resource, not CPU).
 * Oversubscribed, a 1-4 s real-git spec crossed the 5 s default and
 * temp-dir cleanups raced slow children (docs/testing-flakes.md); with
 * the cap the whole suite is both green under overlap and faster.
 */
// Cap 4, not 8 (req-145, owner 2026-11-07): the suite runs beside other sessions'
// gates and builds on one machine, and each worker holds a few hundred MB (JSDOM,
// the engine specs' processes); eight of them per session is what exhausted the RAM.
const maxWorkers = Math.max(2, Math.min(4, Math.floor(availableParallelism() / 4)));

/**
 * Specs that spawn real git / dk / node processes (a single test is 1-5 s
 * on Windows, idle). Their 5 s default measured how busy the machine was,
 * not whether the code works, so this group states its own budget; a hung
 * test still fails, a minute later. Everything else keeps the default.
 */
/**
 * D-134: of those workers, at most three run a process spec at once. The
 * process specs are about 97 % of the suite's file time, and vitest starts
 * the slowest files first — so all four workers sat in the real-dk board
 * specs together, every dk write spawning a dozen git processes. Under a
 * busy machine one write then crossed dk's own fixed 30 s budget (git killed:
 * "exit status 1") and a fresh engine's setup crossed 60 s. vitest takes a
 * project's own cap only in its own group, so the groups run in turn: the
 * units first (all workers, no process spec beside their 5 s budget), then
 * the process specs.
 */
const processWorkers = Math.max(1, maxWorkers - 1);

/**
 * The specs that run the REAL dk (`*.dk.spec.ts`; the engine's logic specs run on the store in
 * memory) are left out unless `DREY_TEST_REAL_DK=1`: `npm run test:all` sets it always, the other
 * scripts when the change touches the pinned dricket or the store or a real-dk spec reaches it
 * (scripts/real-dk-rule.mjs). The script that spawned vitest prints which way it went, and what ran
 * (scripts/real-dk-run.mjs, fed by the setup file test-support/real-dk-record.mts).
 */
const REAL_DK_EXCLUDE = process.env['DREY_TEST_REAL_DK'] === '1' ? [] : ['**/*.dk.spec.ts'];

/**
 * The specs that read Go and C# (`*.readers.spec.ts`) need readers that only Go and the .NET SDK build (`npm run
 * build:code-readers`). Whoever has not built them goes without; where `DREY_CODE_READERS` says that they are there, as in CI, they run.
 */
const readers = builtReaders();
const READERS_EXCLUDE = readers === null && process.env['DREY_CODE_READERS'] === undefined ? ['**/*.readers.spec.ts'] : [];

const PROCESS_SPECS =['packages/**/*.spec.ts', 'plugins/git/**/*.spec.ts', 'electron/**/*.process.spec.ts', 'plugins/**/*.process.spec.ts', 'e2e/fixtures/engine-sweep.spec.ts', 'scripts/**/*.process.spec.mjs'];

export default defineConfig({
  test: {
    maxWorkers,
    testTimeout: UNIT_TIME_MS,
    globals: true,
    setupFiles: ['./test-support/first-date.ts', './test-support/plugin-catalogs.ts', './test-support/look/drey-lists.ts'],
    projects: [
      {
        extends: true,
        test: {
          name: 'processes',
          maxWorkers: processWorkers,
          sequence: { groupOrder: 1 },
          environment: 'node',
          include: PROCESS_SPECS,
          // Setting `exclude` replaces vitest's defaults; keep them.
          exclude: [...configDefaults.exclude, ...REAL_DK_EXCLUDE, ...READERS_EXCLUDE],
          env: { DREY_TEST_CODE_READERS: readers ?? '' },
          testTimeout: 60_000,
          hookTimeout: 60_000,
        },
      },
      {
        extends: true,
        test: {
          name: 'units',
          sequence: { groupOrder: 0 },
          environment: 'node',
          include: ['plugins/**/*.spec.ts', 'electron/**/*.spec.ts', 'shared/**/*.spec.ts', 'libs/board-surface/**/*.spec.ts', 'test-support/**/*.spec.ts', 'e2e/fixtures/**/*.spec.ts', 'scripts/**/*.spec.mjs'],
          exclude: ['plugins/git/**/*.spec.ts', 'electron/**/*.process.spec.ts', 'plugins/**/*.process.spec.ts', 'scripts/**/*.process.spec.mjs', 'e2e/fixtures/engine-sweep.spec.ts', ...configDefaults.exclude, ...REAL_DK_EXCLUDE],
        },
      },
    ],
  },
});
