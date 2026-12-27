import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { exampleManifest, installedIn } from './example-manifest.mjs';
import { filesBelow } from './manifest.mjs';
import { writeStarter } from './starter-files.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
let into;
beforeEach(() => {
  into = mkdtempSync(path.join(tmpdir(), 'starter-'));
});
afterEach(() => rmSync(into, { recursive: true, force: true }));

describe('the starter of a kit', () => {
  it('has the tools of the example and nothing of its web links', () => {
    const sample = JSON.parse(readFileSync(path.join(repoRoot, 'scripts/dev-kit/sample/package.json'), 'utf8'));
    writeStarter(repoRoot, into, exampleManifest(sample, [], installedIn(repoRoot)));
    const files = filesBelow(into);
    expect(files).toEqual(expect.arrayContaining(['.gitignore', 'README.md', 'eslint.config.mjs', 'package-lock.json', 'plugin/main/tsconfig.json', 'plugin/plugin.json', 'vitest.config.mjs']));
    expect(files.filter((file) => /web.?link|\blinks?\b/i.test(readFileSync(path.join(into, file), 'utf8')) && !['AGENTS.md', 'package-lock.json'].includes(file))).toEqual([]);
    const manifest = JSON.parse(readFileSync(path.join(into, 'package.json'), 'utf8'));
    expect(manifest.scripts).toMatchObject({ check: 'npm run typecheck && npm run lint && npm test', try: expect.any(String), package: expect.any(String) });
    expect(JSON.parse(readFileSync(path.join(into, 'package-lock.json'), 'utf8')).packages[''].devDependencies).toEqual(manifest.devDependencies);
  });
});
