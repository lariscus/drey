import { describe, expect, it } from 'vitest';
import { loadCatalog } from '../../shared/i18n';
import { bundledPluginMessages } from '../plugin-catalogs';
import { filesIn, textOf } from './files';
import { fewest } from './lists';

/**
 * D-190: a key the code reads is in the catalog. A missing key is drawn as its own name (the panel menu showed
 * `dock.panel.move_right`), and nothing else fails — so every key written out at a read site is checked here:
 * the `t` pipe of a template and the `t(…)` call of a binding. A key built at runtime cannot be checked; such
 * a read site names its keys in a table instead (`moveLabel` in `src/app/dock/panel-frame.ts`).
 */
const DIRS = ['src/app', 'plugins', 'apps', 'libs', 'electron'];
const KEY = "'([a-z][a-z0-9_]*(?:\\.[a-z0-9_]+)+)'";
const PIPE = new RegExp(`${KEY}\\s*\\|\\s*t\\b`, 'g');
const CALL = new RegExp(`\\b(?:i18n|words)\\.t\\(\\s*${KEY}`, 'g');

describe('the keys the code reads', () => {
  // Circuit breaker (D-228): the scan reads every source file of five roots from disk, 0.4 s
  // alone, growing with the tree; on a busy machine it ran past the default 5 s. The 30 s only
  // bound a scan that hangs.
  it('are all in the catalog', { timeout: 30_000 }, () => {
    const catalog: Readonly<Record<string, string>> = { ...loadCatalog('en'), ...bundledPluginMessages };
    const missing = new Set<string>();
    let reads = 0;
    for (const file of filesIn(DIRS, /\.(html|ts)$/)) {
      const text = textOf(file);
      for (const match of [...text.matchAll(PIPE), ...text.matchAll(CALL)]) {
        reads += 1;
        if (catalog[match[1]!] === undefined) {
          missing.add(`${match[1]} (${file})`);
        }
      }
    }
    expect([...missing].sort()).toEqual([]);
    // The scan itself still finds its read sites (a changed binding name must not empty it).
    expect(reads).toBeGreaterThan(fewest('keyReads'));
  });
});
