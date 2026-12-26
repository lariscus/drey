import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The example's configs take `@drey/e2e` from the kit's packages, which this repository does not install.
vi.mock('@drey/e2e', () => ({ isRunnerTestCommand: () => false, preflight: () => {} }));

const load = async (env) => {
  for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
  vi.resetModules();
  return {
    vitest: (await import('./sample/vitest.config.mjs')).default.test,
    playwright: (await import('./sample/playwright.config.ts')).default,
  };
};

afterEach(() => vi.unstubAllEnvs());

describe("the example's test report", () => {
  it('is not asked for without TEST_REPORT_DIR: both runners keep their own reporters', async () => {
    const { vitest, playwright } = await load({ TEST_REPORT_DIR: '' });
    expect(vitest).not.toHaveProperty('reporters');
    expect(playwright).not.toHaveProperty('reporter');
  });

  it('is written as JSON into that folder, beside the console output', async () => {
    const { vitest, playwright } = await load({ TEST_REPORT_DIR: 'reports', CI: '', GITHUB_ACTIONS: '' });
    expect(vitest.reporters).toEqual(['default', ['json', { outputFile: path.resolve('reports', 'vitest.json') }]]);
    expect(playwright.reporter).toEqual([['list'], ['json', { outputFile: path.resolve('reports', 'playwright.json') }]]);
  });

  it('keeps what a build server gets on its console', async () => {
    const { vitest, playwright } = await load({ TEST_REPORT_DIR: 'reports', CI: 'true', GITHUB_ACTIONS: 'true' });
    expect(vitest.reporters.slice(0, -1)).toEqual(['default', 'github-actions']);
    expect(playwright.reporter[0]).toEqual(['dot']);
  });
});
