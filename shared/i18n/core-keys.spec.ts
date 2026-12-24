import { describe, expect, it } from 'vitest';
import { filesIn, textOf, uncommented } from '../../test-support/look/files';
import { catalogKeys } from './catalog';

/**
 * The core holds only its own texts: every key of its catalog is named by a file of the core. A key that only plugins
 * name belongs into their catalogs, and a key nobody names is dropped. A key that is put together counts through its
 * written-out beginning (`'live.step.' + step`).
 */
const CORE = [
  'src', 'electron', 'shared', 'apps/service-window',
  'libs/angular-text', 'libs/board-surface', 'libs/cards', 'libs/markdown-surface',
  'packages/workspace', 'packages/web-tools', 'packages/companion', 'packages/drey-service',
];
const WHOLE = /(['"`])([a-z][a-z0-9_]*(?:\.[a-z0-9_]+)+)\1/g;
/** Two whole segments at least (filtered below), so that a short beginning does not cover a whole area. */
const BEGINNING = /['"`]([a-z][a-z0-9_]*(?:\.[a-z0-9_]+)*\.(?:[a-z0-9_]+_)?)(?:['"]\s*\+|\$\{)/g;

const namedIn = (texts: readonly string[], pattern: RegExp, group: number): Set<string> =>
  new Set(texts.flatMap((text) => [...text.matchAll(pattern)].map((match) => match[group]!)));

describe('the catalog of the core', () => {
  // The scan reads every source file of the core from disk; the 30 s only bound a scan that hangs.
  it('holds no key that no file of the core names', { timeout: 30_000 }, () => {
    const texts = filesIn(CORE, /\.(html|ts)$/).map((file) => uncommented(textOf(file)));
    const whole = namedIn(texts, WHOLE, 2);
    const beginnings = [...namedIn(texts, BEGINNING, 1)].filter((one) => one.split('.').length > 2);
    const foreign = catalogKeys().filter((key) => !whole.has(key) && !beginnings.some((one) => key.startsWith(one)));
    expect(foreign).toEqual([]);
  });
});
