import { describe, expect, it } from 'vitest';
import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BLOCK_ID, CORE_SPECS, E2E_BLOCKS, SPEC_LIMIT, specsOfBlocks } from './e2e-blocks.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const e2eDir = path.join(repoRoot, 'e2e');

/** Every Playwright spec of a normal run: under `e2e/`, not `fixtures/` (helpers) nor `shots/` (pictures). */
function specFiles(dir = e2eDir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (dir === e2eDir && (entry.name === 'fixtures' || entry.name === 'shots')) continue;
      out.push(...specFiles(full));
    } else if (entry.name.endsWith('.spec.ts')) out.push(path.relative(e2eDir, full).replaceAll('\\', '/'));
  }
  return out.sort();
}

const pluginIds = new Set(readdirSync(path.join(repoRoot, 'plugins')).filter((name) => statSync(path.join(repoRoot, 'plugins', name)).isDirectory()));

describe('the e2e block table (req-997)', () => {
  const files = specFiles();
  const listed = Object.keys(E2E_BLOCKS);

  it('finds the specs', () => {
    expect(files.length).toBeGreaterThan(70);
  });

  it('lists every spec file in at least one block', () => {
    const missing = files.filter((file) => !(E2E_BLOCKS[file]?.length > 0)).map((file) => `${file}: add its blocks to scripts/e2e-blocks.mjs`);
    expect(missing).toEqual([]);
  });

  it('lists only files that exist', () => {
    expect(listed.filter((file) => !files.includes(file))).toEqual([]);
  });

  it('names only real blocks, each once per row', () => {
    const bad = [];
    for (const [file, blocks] of Object.entries(E2E_BLOCKS)) {
      if (new Set(blocks).size !== blocks.length) bad.push(`${file}: a block twice`);
      for (const block of blocks) {
        if (!BLOCK_ID.test(block)) bad.push(`${file}: "${block}" is no block id`);
        else if (block.startsWith('plugin:') && !pluginIds.has(block.slice('plugin:'.length))) bad.push(`${file}: no plugin ${block}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('names listed files as the core, each once, leaving room under the limit', () => {
    expect(CORE_SPECS.filter((file) => !listed.includes(file))).toEqual([]);
    expect(new Set(CORE_SPECS).size).toBe(CORE_SPECS.length);
    expect(CORE_SPECS.length).toBeGreaterThanOrEqual(9);
    expect(CORE_SPECS.length).toBeLessThanOrEqual(14);
    expect(CORE_SPECS.length).toBeLessThan(SPEC_LIMIT);
  });

  it('selects the files of any named block', () => {
    const table = { 'b.spec.ts': ['base'], 'a.spec.ts': ['plugin:x', 'base'], 'flow/c.spec.ts': ['crew'] };
    expect(specsOfBlocks(['plugin:x'], table)).toEqual(['e2e/a.spec.ts']);
    expect(specsOfBlocks(['base', 'crew'], table)).toEqual(['e2e/a.spec.ts', 'e2e/b.spec.ts', 'e2e/flow/c.spec.ts']);
    expect(specsOfBlocks(['plugin:no-such'], table)).toEqual([]);
  });
});
