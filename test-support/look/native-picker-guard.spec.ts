import { describe, expect, it } from 'vitest';
import { filesIn, linesThat } from './files';

/**
 * req-471: no native date or colour input in the app. Chromium draws a
 * date input's calendar in the OS language, and a colour input opens the
 * operating system's colour dialog — both outside the English UI. The
 * app's drawn pickers (`src/app/pickers/`, SDK `ui.pickDate` /
 * `ui.pickColor`) take their place. Time inputs stay: they draw only
 * digits, no words.
 */
const NATIVE = /type\s*=\s*["'](date|datetime-local|month|week|color)["']|\.type\s*=\s*["'](date|datetime-local|month|week|color)["']/;

describe('native pickers (req-471)', () => {
  it('no source draws a native date or colour input', () => {
    const sources = filesIn(['src', 'plugins', 'libs', 'apps'], /\.(ts|html)$/);
    expect(linesThat(sources, (line) => NATIVE.test(line) && !/^\s*(\*|\/\/)/.test(line))).toEqual([]);
  }, 30_000);
});
