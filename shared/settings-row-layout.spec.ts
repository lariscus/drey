import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * req-594: a settings card row (`<app-set-row>`, `api.ui.settings`) keeps its
 * name and description clear of its controls. The text column may shrink
 * (`min-width: 0`) and a word longer than it, a path, breaks inside it
 * (`overflow-wrap: anywhere`) instead of running under the select and the
 * buttons. The drawn layout is measured by `e2e/settings-row-clear.spec.ts`.
 *
 * req-603: the text column keeps a readable minimum width, so a narrow pane
 * never squeezes a name to one letter per line; the row wraps instead and a
 * wide control (the colour swatches) drops under the name and wraps there
 * (`e2e/settings-row-narrow.spec.ts`).
 */

const CSS = readFileSync(join(__dirname, '..', 'src', 'app', 'settings', 'settings-ui.css'), 'utf8').replace(/\r\n/g, '\n');

function rule(selector: string): string {
  const start = CSS.indexOf(`${selector} {`);
  expect(start, `${selector} has a rule`).toBeGreaterThanOrEqual(0);
  return CSS.slice(start, CSS.indexOf('}', start));
}

describe('settings row layout', () => {
  it('lets the text column share the row and breaks a long word inside it', () => {
    const text = rule(':where(.settings-ui) .sc-text');
    expect(text).toContain('flex: 1 1 0;');
    expect(text).toContain('overflow-wrap: anywhere;');
  });

  it('keeps the name readable: a minimum width, and a row that wraps a control too wide to sit beside it', () => {
    expect(rule(':where(.settings-ui) .sc-text')).toContain('min-width: min(12em, 100%);');
    expect(rule(':where(.settings-ui) .sc-row')).toContain('flex-wrap: wrap;');
    expect(rule(':where(.settings-ui) .sc-ctl > *')).toContain('min-width: 0;');
  });

  it('keeps the controls at their size, at most the row', () => {
    const ctl = rule(':where(.settings-ui) .sc-ctl');
    expect(ctl).toContain('flex: none;');
    expect(ctl).toMatch(/max-width: \d+%;/);
  });
});
