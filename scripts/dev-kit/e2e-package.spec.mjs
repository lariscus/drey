import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compileE2e } from './e2e-package.mjs';

/** Each test runs the TypeScript compiler over the whole kit, 1 to 2 s on an idle desk: a circuit breaker, no measure of speed. */
const COMPILE_MS = 60_000;

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

describe('the e2e kit as a package', () => {
  it('carries the general fixture and nothing of Crew', () => {
    const files = [...compileE2e(repoRoot).keys()];
    expect(files).toContain('e2e/fixtures/kit/drey-test.ts');
    expect(files.filter((file) => /tickets|crew|scripted-engine|fixtures\/drey\.ts/.test(file))).toEqual([]);
  }, COMPILE_MS);

  it('refuses a file that is neither a fixture nor a source of Drey', () => {
    expect(() => compileE2e(repoRoot, { a: 'e2e/global-setup.ts' })).toThrow('would carry files that are not of Drey: e2e/global-setup.ts');
  }, COMPILE_MS);
});
