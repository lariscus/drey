import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIRST_WINDOW_BACKGROUND } from './theme-modes';

const read = (file: string): string => readFileSync(join(__dirname, '..', file), 'utf8');

describe('the colour a window shows first', () => {
  it('is the one the splash page states', () => {
    expect(read('public/splash.html')).toMatch(new RegExp(`background: ${FIRST_WINDOW_BACKGROUND};`));
  });

  it('is what the splash and the main window are opened with', () => {
    for (const file of ['electron/splash.ts', 'electron/main-window.ts']) {
      expect(read(file), file).toContain('backgroundColor: FIRST_WINDOW_BACKGROUND');
    }
  });
});
