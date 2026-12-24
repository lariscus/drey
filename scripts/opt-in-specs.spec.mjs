import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { loadOptInSpecs, vitestFilters } from './opt-in-specs.mjs';

it('asks the hook of the repository; without one no spec is left out and nothing is said', async () => {
  const folder = mkdtempSync(path.join(tmpdir(), 'opt-in-'));
  try {
    const hook = path.join(folder, 'hook.mjs');
    const none = await loadOptInSpecs(hook);
    expect(none.isOptIn('a.dk.spec.ts')).toBe(false);
    expect(none.deciderOf('.', {})(['a.ts'], ['a.ts'])).toBeNull();
    const run = none.openRun('.', { full: true });
    expect([run.env, run.note, run.line()]).toEqual([{}, null, null]);
    writeFileSync(hook, 'export const isOptIn = () => true;');
    expect((await loadOptInSpecs(hook)).isOptIn('a.ts')).toBe(true);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

it('takes the filters of a command line, not the values of its flags', () => {
  expect(vitestFilters(['packages/a/src/store', '-t', 'lease', '--reporter', 'json', '--reporter=default'])).toEqual(['packages/a/src/store']);
});
