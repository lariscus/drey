/**
 * The pictures of the handbook and the website (`npm run shots`). Not a test run: a config of its own, so that the
 * e2e suite, its projects and its block table never list these files.
 */
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  outputDir: '../../test-results/shots-run',
  workers: 1,
  timeout: 240_000,
  expect: { timeout: 30_000 },
  reporter: [['list']],
});
