import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { unitOnly } = JSON.parse(readFileSync(path.join(repoRoot, 'scripts', 'optional-plugins.json'), 'utf8'));

describe('the plugins that have unit tests only (scripts/optional-plugins.json)', () => {
  it('names a plugin folder each, once', () => {
    expect(unitOnly.length).toBeGreaterThan(0);
    expect(new Set(unitOnly).size).toBe(unitOnly.length);
    for (const id of unitOnly) {
      expect(existsSync(path.join(repoRoot, 'plugins', id, 'plugin.json')), `plugins/${id}/plugin.json`).toBe(true);
    }
  });

  it('lists no plugin that an e2e spec of its own covers', () => {
    const blocks = readFileSync(path.join(repoRoot, 'scripts', 'e2e-blocks.mjs'), 'utf8');
    for (const id of unitOnly) {
      expect(blocks, `plugin:${id} has an e2e row`).not.toContain(`'plugin:${id}'`);
    }
  });
});
