/** The one file Drey Service ships as: it needs nothing beside it, and holds nothing whose change is no change of the service. */
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { builtinModules } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bundleService } from './bundle-service.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

describe('the one file of Drey Service', () => {
  let folder;
  let file;
  let text;

  beforeAll(async () => {
    folder = await mkdtemp(path.join(tmpdir(), 'drey-one-file-'));
    file = path.join(folder, 'service-entry.js');
    await bundleService(repoRoot, file);
    text = await readFile(file, 'utf8');
  });

  afterAll(() => rm(folder, { recursive: true, force: true }));

  it('runs where nothing of Drey lies beside it', () => {
    const run = spawnSync(process.execPath, [file, '--version'], { encoding: 'utf8', cwd: folder });
    expect(run.stderr).toBe('');
    expect(run.stdout).toMatch(/^Drey Service .*#[0-9a-f]{16}\)/);
  });

  it('asks for nothing but what Node brings', () => {
    const asked = [...text.matchAll(/\brequire\("([^"]+)"\)/g)].map((match) => match[1].replace(/^node:/, ''));
    expect(asked.length).toBeGreaterThan(5);
    expect(asked.filter((name) => !builtinModules.includes(name))).toEqual([]);
  });

  it('holds neither the minor of the plugin SDK nor a path of this machine', () => {
    expect(text).not.toMatch(/\bminor\b/);
    expect(text).not.toContain('../node_modules');
    // The whole path in both spellings: a checkout may be called `drey`, a word the file holds.
    expect(text).not.toContain(repoRoot.replaceAll('\\', '/'));
    expect(text).not.toContain(JSON.stringify(repoRoot).slice(1, -1));
  });
});
