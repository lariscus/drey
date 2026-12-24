import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/** The shared edges of the chrome (req-415, board Polish 4): scrollbar, focus ring, menu rows, dialog widths -- and the hit areas and heights of req-727. */
const ROOT = join(__dirname, '..');
const styles = readFileSync(join(ROOT, 'src', 'styles.css'), 'utf8');

describe('the shared edges', () => {
  it('draws scrollbars 6 px wide', () => {
    expect(styles).toMatch(/::-webkit-scrollbar \{\s*width: 6px;\s*height: 6px;/);
    expect(styles).toMatch(/--scrollbar-w: 6px;/);
  });

  it('has one keyboard focus ring: 2 px accent at offset 2, from :focus-visible', () => {
    expect(styles).toMatch(/^:focus-visible \{\s*outline: 2px solid var\(--accent\);\s*outline-offset: 2px;/m);
  });

  it('gives menu rows 28 px and dialogs their three widths', () => {
    expect(styles).toMatch(/--menu-row-h: 28px/);
    expect(styles).toMatch(/--dialog-w: 420px/);
    for (const dialog of ['confirm-dialog/confirm-dialog', 'exit-confirm-dialog/exit-confirm-dialog']) {
      expect(readFileSync(join(ROOT, 'src', 'app', `${dialog}.css`), 'utf8')).toContain('var(--dialog-w)');
    }
  });

  it('lifts the panel frame\'s menu with the popover shadow', () => {
    const frame = readFileSync(join(ROOT, 'src', 'app', 'dock', 'panel-frame.css'), 'utf8');
    expect(frame).toMatch(/\.ctx-menu \{[^}]*box-shadow: var\(--popover-shadow\);/);
  });

  it('keeps the hit areas and heights of the chrome: icon button 28, frame button 32, panel header 32, list row 28, status bar 24 (req-727)', () => {
    // The polish pass, row 2: a panel's icon button grows from 24 to 28, the frame's from 30 to 32, the panel
    // header from 28 to 32, the list row from 26 to 28, and the status bar shrinks from 26 to 24.
    expect(styles).toMatch(/--icon-btn:\s*28px;/);
    expect(styles).toMatch(/--chrome-btn:\s*32px;/);
    expect(styles).toMatch(/--panel-head-h:\s*32px;/);
    expect(styles).toMatch(/--row-h:\s*28px;/);
    expect(styles).toMatch(/--status-h:\s*24px;/);
    // The global button and the panel header read the tokens; the strip's toggles and the rail's buttons stay 28 and 32.
    expect(styles).toMatch(/\.icon-btn \{[^}]*width: var\(--icon-btn\);[^}]*height: var\(--icon-btn\);/);
    const frame = readFileSync(join(ROOT, 'src', 'app', 'dock', 'panel-frame.css'), 'utf8');
    expect(frame).toMatch(/\.head \{[^}]*min-height: var\(--panel-head-h\);/);
    expect(readFileSync(join(ROOT, 'src', 'app', 'status-bar', 'status-bar.css'), 'utf8')).toMatch(/:host \{[^}]*height: var\(--status-h\);/);
  });
});
