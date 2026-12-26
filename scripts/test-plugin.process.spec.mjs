import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { noSpecMessage } from './test-plugin-scope.mjs';

const root = path.resolve(import.meta.dirname, '..');
const run = (...args) => {
  const { status, stdout, stderr } = spawnSync(process.execPath, [path.join(import.meta.dirname, 'test-plugin.mjs'), ...args], { cwd: root, encoding: 'utf8' });
  return { status, text: stdout + stderr };
};

describe('npm run test:plugin with a path that matches no spec of it', () => {
  it('is red and names the path and the command that covers it', () => {
    const { status, text } = run('libs/cards');
    expect(status).toBe(1);
    expect(text).toContain('"libs/cards" matches no spec of test:plugin');
    expect(text).toContain('npm run test:app -- <a *.spec.ts under libs/cards>');
  });

  it('is red too beside a path that has specs, and runs none of those', () => {
    const { status, text } = run('scripts/opt-in-specs', 'libs/cards', '-t', 'no such test');
    expect(status).toBe(1);
    expect(text).toContain('"libs/cards" matches no spec of test:plugin');
    expect(text).not.toContain('scripts/opt-in-specs');
  });

  it('names a command only where one is known', () => {
    expect(noSpecMessage('src/app/a.spec.ts', root)).toContain('npm run test:app -- src/app/a.spec.ts');
    expect(noSpecMessage('e2e/zen.spec.ts', root)).toContain('npm run e2e:run -- e2e/zen.spec.ts');
    expect(noSpecMessage('docs', root)).toBe('"docs" matches no spec of test:plugin, nothing ran.');
  });
});
