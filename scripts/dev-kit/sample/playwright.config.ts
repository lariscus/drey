import path from 'node:path';
import { isRunnerTestCommand, preflight } from '@drey/e2e';
import { defineConfig } from '@playwright/test';

const outputDir = path.resolve('test-results');
if (isRunnerTestCommand(process.argv)) preflight(outputDir);

export default defineConfig({
  testDir: 'e2e',
  outputDir,
  globalSetup: '@drey/e2e/sweep',
  globalTeardown: '@drey/e2e/sweep',
  timeout: 60_000,
  expect: { timeout: 10_000 },
});
