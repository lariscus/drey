/**
 * The type tokens of the desk's sheet that nothing outside of it can say: the root size and the reading scale. Who uses
 * which size: `test-support/look/type-scale.spec.ts`.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { sheetText } from '../test-support/look/colours';
import { DEFAULT_EDITOR_TEXT_SIZE } from './config/schema';

const sheet = sheetText('src/styles.css');

describe('the type tokens of the desk (req-460, req-726)', () => {
  it('the root font size follows the chrome text', () => {
    const at = sheet.indexOf('\nhtml,\nbody {');
    expect(at).toBeGreaterThanOrEqual(0);
    expect(sheet.slice(at, sheet.indexOf('\n}', at))).toMatch(/font-size:\s*var\(--fs-text\);/);
  });

  it('keeps the content default in one place with its token, and the H1 step with the editor rule (req-726)', () => {
    // `--content-size` of the sheet is the default the config falls back to; ThemeService overwrites it with the setting.
    expect(sheet).toMatch(new RegExp(`--content-size:\\s*${DEFAULT_EDITOR_TEXT_SIZE}px;`));
    expect(sheet).toMatch(/--fs-body:\s*var\(--content-size\);/);
    expect(sheet).toMatch(/--fs-h2:\s*var\(--fs-body\);/);
    // The H1 step is written twice: as the token and in the editor's own heading rule (`libs/markdown-surface`).
    const token = /--fs-h1:\s*calc\(var\(--fs-body\) \* ([\d.]+)\)/.exec(sheet)?.[1];
    const rule = /tag: t\.heading1,[^}]*?fontSize: '([\d.]+)em'/.exec(readFileSync('libs/markdown-surface/src/editor-theme.ts', 'utf8'))?.[1];
    expect(token).toBeDefined();
    expect(rule).toBe(token);
  });
});
