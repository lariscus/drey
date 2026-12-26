import path from 'node:path';
import { isRunnerTestCommand, preflight } from '@drey/e2e';
import { defineConfig } from '@playwright/test';

const outputDir = path.resolve('test-results');
if (isRunnerTestCommand(process.argv)) preflight(outputDir);

const reports = process.env.TEST_REPORT_DIR;

export default defineConfig({
  testDir: 'e2e',
  outputDir,
  globalSetup: '@drey/e2e/sweep',
  globalTeardown: '@drey/e2e/sweep',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  // A list of reporters replaces Playwright's own, so that one is named beside the JSON one.
  ...(reports ? { reporter: [[process.env.CI ? 'dot' : 'list'], ['json', { outputFile: path.resolve(reports, 'playwright.json') }]] } : {}),
});
