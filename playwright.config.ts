import * as path from 'node:path';
import { defineConfig } from '@playwright/test';
import { serialFilePatterns } from './e2e/fixtures/e2e-projects';
import { isRunnerTestCommand, preflight } from './e2e/fixtures/preflight';

// Before Playwright clears `test-results/` (its first step, ahead of `globalSetup`): end what earlier runs left
// behind -- Drey Services (D-43), shells (D-335) -- and stop at once on a folder still held open.
if (isRunnerTestCommand(process.argv)) {
  preflight(path.join(__dirname, 'test-results'));
}

/**
 * Playwright drives the *built* Electron app end-to-end (main + preload +
 * renderer + IPC), not the renderer in a stock browser -- almost every
 * flow in Drey crosses the `contextBridge` boundary, so a browser-only
 * harness would test very little of it.
 *
 * Prerequisite: `dist-electron/` and `dist/drey/browser/` must be current.
 * `npm run e2e` runs `npm run build` first; `npm run e2e:run` assumes you
 * already have a fresh build (faster inner loop). There is deliberately no
 * `webServer` block -- tests load the production renderer from disk via the
 * `app://` scheme, so `ng serve` is not involved.
 */
const IGNORED = ['**/fixtures/**', '**/shots/**'];
// Chosen by measurement (milestone 910, docs/agents/toolchain.md): each worker drives an Electron
// app, a Drey Service and, in the flow specs, dk and git. Six were two minutes faster and turned five to seven tests
// red a run from load races; four had none.
const DEFAULT_WORKERS = 4;
const WORKERS = Math.max(1, Number(process.env['DREY_E2E_WORKERS'] ?? DEFAULT_WORKERS) || DEFAULT_WORKERS);
const DEFAULT_FLOW_WORKERS = 2;
const FLOW_WORKERS = Math.max(1, Number(process.env['DREY_E2E_FLOW_WORKERS'] ?? DEFAULT_FLOW_WORKERS) || DEFAULT_FLOW_WORKERS);
const FLOW_SPECS = /[\\/]e2e[\\/]flow[\\/][^\\/]+\.spec\.ts$/;

export default defineConfig({
  testDir: './e2e',
  // The engine a launch spawns outlives Drey by design; only the fixture's
  // teardown ends it, and an aborted or timed-out run never gets there. The
  // preflight above and both hooks sweep what earlier runs left behind
  // (`e2e/fixtures/engine-sweep.ts`, D-43; `e2e/fixtures/shell-sweep.ts`).
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  // `fixtures/` holds helpers and their vitest specs, never Playwright tests; `shots/` takes pictures (`npm run shots`).
  testIgnore: IGNORED,
  // Several workers (milestone 910): every launch has its own `--user-data-dir` (so the
  // single-instance lock never collides), home and Drey Service (`fixtures/drey.ts`), every mock server its
  // worker's port (`fixtures/worker-port.ts`). A file's tests stay in one worker, in order (no `fullyParallel`):
  // many files share one world across their tests. `DREY_E2E_WORKERS` overrides the count.
  workers: WORKERS,
  fullyParallel: false,
  // Three projects, one worker pool. `flow`: the full-flow specs (`e2e/flow/`), each on a real Drey Service, dk
  // and git; at most FLOW_WORKERS of them at once (all at once made each two to four times slower and one red),
  // listed first so the longest files start first. `parallel`: everything else that is isolated per launch.
  // `serial`: the files of `fixtures/e2e-projects.ts`, which use something the machine has once (the system
  // clipboard); one at a time, beside the others. The baseline key (`<file>:<title path>`) carries no project
  // name, and each test runs in exactly one project.
  projects: [
    { name: 'flow', testMatch: FLOW_SPECS, workers: FLOW_WORKERS },
    { name: 'serial', testMatch: serialFilePatterns(), workers: 1 },
    { name: 'parallel', testIgnore: [...IGNORED, FLOW_SPECS, ...serialFilePatterns()] },
  ],
  forbidOnly: !!process.env['CI'],
  retries: process.env['CI'] ? 1 : 0,
  // Electron cold-start is a few seconds on top of the actual assertions.
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // The JSON report is always written: `scripts/e2e-baseline.mjs` compares it with `e2e/baseline.json` (allowed red
  // and skipped tests, which only shrink); `e2e:gate` does it after every run, `npm run e2e:check` after a partial one.
  reporter: process.env['CI']
    ? [['github'], ['html', { open: 'never' }], ['json', { outputFile: 'test-results/e2e-report.json' }]]
    : [['list'], ['html', { open: 'never' }], ['json', { outputFile: 'test-results/e2e-report.json' }]],
  use: {
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
});
