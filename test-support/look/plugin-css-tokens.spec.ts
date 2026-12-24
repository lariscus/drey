/**
 * Every `var(--x)` in a plugin's stylesheet names a token somebody sets: the host (the stylesheets of `src/` and
 * `libs/`, and what their code sets) or the plugin itself. An unset one falls back or draws nothing, silently. A
 * fallback does not excuse it.
 */
import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DESK_TOKENS } from './desk';
import { filesIn, textOf } from './files';
import { rows } from './lists';

const files = (...folders: string[]): string[] => filesIn(folders, /\.(css|ts|html)$/);

/** What a file sets: a declaration (`--x:`, in a sheet, a style string or a style object) or `setProperty('--x', …)`. */
const SET = /(?<![\w-])(--[\w-]+)['"]?\s*:|setProperty\(\s*['"`](--[\w-]+)|\[style\.(--[\w-]+)/g;
const USED = /var\(\s*(--[\w-]+)/g;

const read = (path: string): string => textOf(path).replace(/\/\*[\s\S]*?\*\//g, '');
const setIn = (paths: readonly string[]): string[] => paths.flatMap((path) => [...read(path).matchAll(SET)].map((m) => m[1] ?? m[2] ?? m[3]!));

describe('the tokens of a plugin stylesheet', () => {
  const host = new Set([...setIn(files(...DESK_TOKENS)), ...rows('hostTokens')]);
  const plugins = readdirSync('plugins', { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);

  it('are all set by the host or by the plugin itself', () => {
    const unknown = plugins.flatMap((plugin) => {
      const own = files(`plugins/${plugin}`);
      const set = new Set(setIn(own));
      return own
        .filter((path) => path.endsWith('.css'))
        .flatMap((path) => [...read(path).matchAll(USED)].map((m) => m[1]!).filter((token) => !host.has(token) && !set.has(token)).map((token) => `${path}: ${token}`));
    });
    expect(unknown).toEqual([]);
  });
});

describe('the tokens of the app’s own stylesheets', () => {
  const own = files('src', 'libs', 'apps');

  it('are all set by the app, or by a plugin that styles a part of it', () => {
    const set = new Set([...setIn(files(...DESK_TOKENS)), ...setIn(own), ...setIn(files('plugins')), ...rows('openTokens')]);
    const unknown = own
      .filter((path) => path.endsWith('.css'))
      .flatMap((path) => [...read(path).matchAll(USED)].map((m) => m[1]!).filter((token) => !set.has(token)).map((token) => `${path}: ${token}`));
    expect(unknown).toEqual([]);
  });
});
