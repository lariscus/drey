/**
 * D-264: the release gate builds no plugins, and only that build held ADR-0044 rule 1. Here every plugin
 * renderer's import graph goes through the same esbuild rule, written nowhere.
 */
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { afterEach, describe, expect, it } from 'vitest';
import { onlyOwnSources } from './own-sources-rule.mjs';

const repoRoot = path.resolve(import.meta.dirname, '..');

/** The errors of bundling one plugin's renderer under the rule, in memory. */
async function violations(root, id) {
  const pluginDir = path.join(root, 'plugins', id);
  try {
    await build({
      entryPoints: [path.join(pluginDir, 'renderer', 'index.ts')],
      bundle: true,
      write: false,
      platform: 'browser',
      format: 'esm',
      logLevel: 'silent',
      plugins: [onlyOwnSources(root, pluginDir)],
    });
    return [];
  } catch (error) {
    return error.errors.map((e) => e.text);
  }
}

const plugins = readdirSync(path.join(repoRoot, 'plugins')).filter((id) => existsSync(path.join(repoRoot, 'plugins', id, 'renderer', 'index.ts')));

describe('a plugin renderer takes only its own sources (ADR-0044 rule 1)', () => {
  it('holds for every plugin renderer of the repo', async () => {
    expect(plugins.length).toBeGreaterThan(10);
    const found = await Promise.all(plugins.map((id) => violations(repoRoot, id)));
    expect(found.flat()).toEqual([]);
  });

  let tmp = null;
  afterEach(() => {
    if (tmp) rmSync(tmp, { recursive: true, force: true });
    tmp = null;
  });

  it('turns red for a package reached through a shared module, and for another plugin; a type import passes', async () => {
    tmp = mkdtempSync(path.join(tmpdir(), 'own-sources-'));
    const files = {
      'shared/helper.ts': "import { x } from 'some-package';\nexport const y = x;",
      'plugins/a/renderer/index.ts': "export { y } from '../../../shared/helper';\nexport { z } from '../../b/z';",
      'plugins/b/z.ts': 'export const z = 1;',
      'plugins/c/renderer/index.ts': "import type { T } from 'some-package';\nexport const t: T | null = null;",
    };
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(tmp, file)), { recursive: true });
      writeFileSync(path.join(tmp, file), text);
    }
    const found = await violations(tmp, 'a');
    expect(found).toHaveLength(2);
    expect(found.join('\n')).toContain('imports the package "some-package"');
    expect(found.join('\n')).toContain('"../../b/z", which is neither inside its own plugin folder');
    expect(await violations(tmp, 'c')).toEqual([]);
  });
});
