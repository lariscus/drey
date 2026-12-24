import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, expect, type ElectronApplication, type Locator, type Page } from './fixtures/drey';
import { expectActiveNote } from './fixtures/active-note';

/**
 * req-468: the toolbar's buttons, groups and order are fixed, narrow widths move
 * C and then B into … in the bar's order, … holds Formatting above Document, and the context menu
 * offers what the click is on. req-728 on top: the strip is off unless pinned -- the bar then holds
 * the path and the document's actions, its doors are the … row, the right-click row (their spec:
 * editor-context-menu.spec.ts), the `/` menu and `Ctrl+F1` -- and the path starts on the text
 * column's left edge. With `DREY_FIDELITY_SHOTS=1` it also writes the screenshots the
 * fidelity rule asks for to `test-results/fidelity/editor-toolbar-<name>.png`:
 *
 *   . .\env.ps1
 *   $env:DREY_FIDELITY_SHOTS = '1'
 *   npm run e2e:run -- fidelity-editor-toolbar
 */

const SHOTS = !!process.env['DREY_FIDELITY_SHOTS'];
const OUT = path.resolve(__dirname, '..', 'test-results', 'fidelity');

const NOTE_PATH = 'ticket-schema.md';
const NOTE = [
  '## Layout',
  '',
  'One file per ticket. The phase is the directory. The filename is the identity.',
  '',
  'See [ADR-0076](https://example.com/adr) for the format.',
  '',
  '| Phase | Folder |',
  '| --- | --- |',
  '| Inbox | 10-inbox |',
  '',
].join('\n');

test.use({
  seedVault: { [NOTE_PATH]: NOTE },
  launchArgs: ['--force-device-scale-factor=1'],
  appConfig: {
    plugins: { disabled: ['sample', 'browser', 'drawio', 'ocr'] },
    spellcheck: { enabled: false },
  },
});

/** The full-width strip: each button's title, `|` for a group separator. */
const STRIP = ['Bold', 'Italic', 'Strikethrough', 'Text color', 'Inline code', '|', 'Paragraph style', 'Bullet list', 'Numbered list', 'Blockquote', '|', 'Link', 'Table'];

/** The open … menu: group heads and row labels, `—` for a separator. */
const MORE_ROWS = ['Formatting', 'Strikethrough', 'Inline code', '—', 'Blockquote', '—', 'Link', 'Table', '—', 'Clear formatting', 'Code block', 'Horizontal rule', 'Decrease indent', 'Increase indent', 'Task list', 'More text formats', 'Insert', 'Formatting toolbar', '—', 'Document', 'Export as PDF…', 'History…', 'Save as…', 'Line numbers', 'Suggest tags', 'Git history…'];

async function sizeWindow(app: ElectronApplication, w: number, h: number): Promise<void> {
  await app.evaluate(
    ({ BrowserWindow }, size) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (win.webContents.getURL().startsWith('app://')) win.setContentSize(size.w, size.h);
      }
    },
    { w, h },
  );
}

async function shot(page: Page, name: string): Promise<void> {
  if (!SHOTS) {
    return;
  }
  fs.mkdirSync(OUT, { recursive: true });
  await page.waitForTimeout(250); // past the menus' 140 ms fade-in
  await page.screenshot({ path: path.join(OUT, `editor-toolbar-${name}.png`) });
}

/** Pins the formatting strip, which is off unless pinned (req-728): `Ctrl+F1`, the keyboard command's chord. */
async function pinStrip(page: Page): Promise<void> {
  await page.keyboard.press('Control+F1');
  await expect(page.locator('app-editor .chrome .strip > button').first()).toBeVisible();
}

/** Opens the note with the caret in its first line -- the strip pinned, unless `pinned` is false (req-728). */
async function openNote(page: Page, pinned = true): Promise<void> {
  await page.locator('app-dock[side="left"] .node.file', { hasText: NOTE_PATH }).click();
  await expectActiveNote(page, NOTE_PATH);
  await page.locator('app-editor .cm-content .cm-line').first().click();
  if (pinned) {
    await pinStrip(page);
  }
}

/** The two axes of the meta bar (req-728), in viewport px. */
interface Axes {
  /** Where the path begins. */
  path: number;
  /** Where the text begins: the column's box plus its own left padding. */
  text: number;
  /** Where the bar's right cluster -- the document's actions and … -- ends. */
  cluster: number;
  /** Where the bar's own content ends, its right padding left out. */
  edge: number;
  /** The inset the editor wrote to its host, as `--path-inset`. */
  inset: string;
}

async function axes(page: Page): Promise<Axes> {
  return page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>('app-editor .chrome:not(.chrome-lines)')!;
    const path = bar.querySelector<HTMLElement>('.path')!;
    const content = document.querySelector<HTMLElement>('app-editor .cm-content')!;
    const rights = [bar.querySelector('.actions')!, bar.querySelector('.more')!].map((el) => el.getBoundingClientRect().right);
    return {
      path: path.getBoundingClientRect().left,
      text: content.getBoundingClientRect().left + parseFloat(getComputedStyle(content).paddingLeft),
      cluster: Math.max(...rights),
      edge: bar.getBoundingClientRect().right - parseFloat(getComputedStyle(bar).paddingRight),
      inset: (document.querySelector('app-editor') as HTMLElement).style.getPropertyValue('--path-inset'),
    };
  });
}

/** The column settles after the note opens (docks, scrollbar): reads the axes until two agree. */
async function settledAxes(page: Page): Promise<Axes> {
  let read = await axes(page);
  for (let tries = 0; tries < 20; tries++) {
    await page.waitForTimeout(100);
    const again = await axes(page);
    if (JSON.stringify(again) === JSON.stringify(read)) {
      return read;
    }
    read = again;
  }
  return read;
}

const stripButtons = (page: Page): Locator => page.locator('app-editor .chrome .strip > button');

test('off unless pinned: the bar holds the path and the document\'s actions, and every formatting button is in … (req-728)', async ({ page, electronApp }) => {
  await sizeWindow(electronApp, 1440, 900);
  await openNote(page, false);
  await expect(stripButtons(page)).toHaveCount(0);
  await expect(page.locator('app-editor .chrome .path')).toBeVisible();
  await expect(page.locator('app-editor .chrome .actions .mode-switch')).toBeVisible();
  await page.locator('app-editor .chrome .more').click();
  await expect(page.locator('app-editor .more-menu')).toBeVisible();
  const rows = await menuRows(page, 'app-editor .more-menu > button:not(.toolbar-toggle) > .lbl, app-editor .more-menu > .menu-label');
  expect(rows.slice(0, 4)).toEqual(['Formatting', 'Bold', 'Italic', 'Strikethrough']);
  const toggle = page.locator('app-editor .more-menu .toolbar-toggle');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(toggle.locator('.key')).toHaveText('Ctrl F1');
  await toggle.click();
  await expect(page.locator('app-editor .more-menu')).toHaveCount(0);
  await expect(stripButtons(page).first()).toBeVisible();
  await shot(page, 'pinned');
  // The … row releases it again.
  await page.locator('app-editor .chrome .more').click();
  await expect(page.locator('app-editor .more-menu .toolbar-toggle')).toHaveAttribute('aria-checked', 'true');
  await page.locator('app-editor .more-menu .toolbar-toggle').click();
  await expect(stripButtons(page)).toHaveCount(0);
});

test('`/` offers Formatting toolbar, and a pick turns the strip without changing the note (req-728)', async ({ page, electronApp }) => {
  await sizeWindow(electronApp, 1440, 900);
  await openNote(page, false);
  const content = page.locator('app-editor .cm-content');
  const popup = page.locator('.cm-tooltip-autocomplete');
  const firstLine = content.locator('.cm-line').first();

  await page.keyboard.press('End');
  await page.keyboard.type(' /for');
  await expect(popup).toBeVisible();
  const entry = popup.locator('li', { hasText: 'Formatting toolbar' });
  await expect(entry).toContainText('Pin the formatting toolbar');
  await entry.click();
  await expect(popup).toHaveCount(0);
  await expect(stripButtons(page).first()).toBeVisible();
  await expect(content).not.toContainText('/for');

  // Pinned, the same entry says it hides the strip, and does.
  await firstLine.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' /formatting');
  await expect(popup).toBeVisible();
  await expect(popup.locator('li', { hasText: 'Formatting toolbar' })).toContainText('Unpin the formatting toolbar');
  await popup.locator('li', { hasText: 'Formatting toolbar' }).click();
  await expect(stripButtons(page)).toHaveCount(0);
  await expect(content).not.toContainText('/formatting');
});

test('the path starts on the text column\'s left edge, and the actions and … sit at the pane\'s right edge (req-728)', async ({ page, electronApp }) => {
  // Wide enough for the 784 px column to centre inside the pane beside both docks.
  await sizeWindow(electronApp, 1800, 900);
  await openNote(page, false);
  const offBy = async (): Promise<number> => {
    const a = await settledAxes(page);
    return Math.abs(a.path - a.text);
  };
  await expect.poll(offBy, { timeout: 10_000 }).toBeLessThan(1);
  const wide = await settledAxes(page);
  expect(Math.abs(wide.cluster - wide.edge)).toBeLessThan(1);
  expect(parseFloat(wide.inset)).toBeGreaterThan(16); // a reading, not the bar's own margin
  await shot(page, 'path-on-column');

  // Line numbers on: the number column moves the text to the right, and the path with it.
  await page.keyboard.press('Control+G');
  await expect.poll(async () => (await axes(page)).inset, { timeout: 10_000 }).not.toBe(wide.inset);
  const numbered = await settledAxes(page);
  expect(Math.abs(numbered.path - numbered.text)).toBeLessThan(1);
  expect(numbered.text).toBeGreaterThan(wide.text);
  await page.keyboard.press('Control+G');
  await expect.poll(async () => (await axes(page)).inset, { timeout: 10_000 }).toBe(wide.inset);

  // The readable line off: the text fills the pane from its own padding, and the path follows it there.
  await page.evaluate(() => (document.documentElement.dataset['readableLine'] = 'off'));
  await expect.poll(async () => (await axes(page)).inset, { timeout: 10_000 }).not.toBe(wide.inset);
  const full = await settledAxes(page);
  expect(Math.abs(full.path - full.text)).toBeLessThan(1);
  expect(full.text).toBeLessThan(wide.text);
  expect(parseFloat(full.inset)).toBeLessThan(parseFloat(wide.inset));
});

/** The app's strip as `STRIP` writes it: aria-labels, `|` for a separator; a plugin's bar button (the templates picker) is not in the list. */
const appStrip = (page: Page): Promise<string[]> =>
  page
    .locator('app-editor .chrome .strip > *')
    .evaluateAll((els) =>
      els
        .filter((el) => !(el.getAttribute('data-item') ?? '').startsWith('plugin-'))
        .map((el) => (el.classList.contains('divider') ? '|' : (el.getAttribute('aria-label') ?? ''))),
    );

/** Narrows the meta bar to `width` px, as a narrow editor column would. */
async function narrowTo(page: Page, width: number): Promise<void> {
  await page.evaluate((w) => {
    const chrome = document.querySelector<HTMLElement>('app-editor .chrome');
    if (chrome !== null) {
      chrome.style.width = `${w}px`;
      chrome.style.maxWidth = `${w}px`;
    }
  }, width);
  await page.waitForTimeout(150);
}

/**
 * The menu is drawn as a menu, not as loose buttons (a lost stylesheet rule once stacked raw
 * buttons): an opaque surface with the popover border, 28 px rows without a border of their own.
 */
async function expectStyledMenu(page: Page, menu: string, rows: string): Promise<void> {
  const style = await page.locator(menu).first().evaluate((el, rowSel) => {
    const box = getComputedStyle(el);
    const row = el.querySelector(rowSel);
    const rowBox = row === null ? null : getComputedStyle(row);
    return {
      background: box.backgroundColor,
      border: box.borderTopWidth,
      rowHeight: row === null ? 0 : row.getBoundingClientRect().height,
      rowBorder: rowBox?.borderTopWidth ?? '',
      rowBackground: rowBox?.backgroundColor ?? '',
    };
  }, rows);
  expect(style.background).not.toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
  expect(style.border).toBe('1px');
  expect(style.rowHeight).toBeCloseTo(28, 1);
  expect(style.rowBorder).toBe('0px');
  expect(style.rowBackground).toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
}

const menuRows = (page: Page, selector: string): Promise<string[]> =>
  page.locator(selector).evaluateAll((els) =>
    els.map((el) =>
      el.classList.contains('menu-sep') || el.classList.contains('ctx-sep')
        ? '—'
        : (el.querySelector('.lbl')?.textContent ?? el.textContent ?? '').trim(),
    ),
  );

test('at the editor\'s minimum width the pinned strip gives way and … stays inside the bar (D-113)', async ({ page, electronApp }) => {
  await sizeWindow(electronApp, 1440, 900);
  await openNote(page);
  await page.locator('app-editor .cm-content').click();
  await page.keyboard.type('x'); // unsaved: Save takes its place in the bar too
  await expect(page.locator('app-editor .chrome .save')).toBeVisible();
  await narrowTo(page, 360);
  const a = await axes(page);
  expect(a.cluster).toBeLessThanOrEqual(a.edge + 0.5);
  expect(await appStrip(page)).not.toContain('Numbered list');
  await page.locator('app-editor .chrome .more').click();
  await expect(page.locator('app-editor .more-menu [data-item="ordered"]')).toBeVisible();
});

test('full width: the fixed buttons, groups and order; … is rightmost', async ({ page, electronApp }) => {
  await sizeWindow(electronApp, 1440, 900);
  await openNote(page);
  const strip = await appStrip(page);
  expect(strip).toEqual(STRIP);
  await expect(page.locator('app-editor .chrome .strip [data-item="paragraph"]')).toHaveText(/Heading 2/);
  const last = await page.locator('app-editor .chrome app-markdown-toolbar > *').evaluateAll((els) => els.filter((el) => el.tagName !== 'INPUT').pop()?.getAttribute('data-item'));
  expect(last).toBe('more');
  await shot(page, 'full');
});

test('narrow: C goes first, then B; … keeps the bar order and holds Formatting above Document', async ({ page, electronApp }) => {
  await sizeWindow(electronApp, 1440, 900);
  await openNote(page);
  // The path and the actions hold their room first (req-728), so the bar's own width at which Table (C) has gone
  // and Link (B) is still there is 680 px, not 600 as before them.
  await narrowTo(page, 680);
  expect(await appStrip(page)).not.toContain('Table');
  expect(await appStrip(page)).toContain('Link');
  await shot(page, 'narrow-680');

  await narrowTo(page, 440);
  expect(await appStrip(page)).toEqual(['Bold', 'Italic', 'Text color', '|', 'Paragraph style', 'Bullet list', 'Numbered list']);
  await page.locator('app-editor .chrome .more').click();
  await expect(page.locator('app-editor .more-menu')).toBeVisible();
  await expectStyledMenu(page, 'app-editor .more-menu', ':scope > button:not(:hover)');
  // The templates plugin's bar button follows Table into …; the list has no plugin.
  const rows = (await menuRows(page, 'app-editor .more-menu > .menu-label, app-editor .more-menu > button:not([data-item^="plugin-"]), app-editor .more-menu > .menu-sep'));
  // Formatting matches row for row; Document holds the note's rows (History… and the plugins'
  // rows depend on the vault: no Git here, the Assistant's Actions are extra).
  const head = MORE_ROWS.indexOf('Document');
  expect(rows.slice(0, head + 1)).toEqual(MORE_ROWS.slice(0, head + 1));
  expect(rows.slice(head + 1)).toEqual(expect.arrayContaining(['Export as PDF…', 'Save as…', 'Line numbers']));
  await shot(page, 'more-menu');
});

test('context menu: plain text, selection, table, link (four cases), each closed by the strip\'s row (req-728)', async ({ page, electronApp }) => {
  await sizeWindow(electronApp, 1440, 900);
  await openNote(page);
  const editor = page.locator('app-editor').first();
  const rows = async (): Promise<string[]> => {
    await expect(page.locator('app-editor-context-menu .ctx-menu')).toBeVisible();
    await expectStyledMenu(page, 'app-editor-context-menu .ctx-menu', ':scope > button:not(:disabled):not(:hover)');
    return menuRows(page, 'app-editor-context-menu .ctx-menu > button, app-editor-context-menu .ctx-menu > .ctx-sep');
  };

  await editor.locator('.cm-content .cm-line', { hasText: 'One file per ticket' }).click({ button: 'right' });
  expect(await rows()).toEqual(['Cut', 'Copy', 'Paste', 'Select all', '—', 'Formatting toolbar']);
  await shot(page, 'context-text');
  await page.keyboard.press('Escape');

  await editor.locator('.cm-content .cm-line', { hasText: 'One file per ticket' }).dblclick();
  await editor.locator('.cm-content .cm-line', { hasText: 'One file per ticket' }).click({ button: 'right' });
  const selection = await rows();
  expect(selection.slice(0, 5)).toEqual(['Cut', 'Copy', 'Paste', 'Select all', '—']);
  expect(selection).toContain('Comment');
  expect(selection.at(-1)).toBe('Formatting toolbar');
  await shot(page, 'context-selection');
  await page.keyboard.press('Escape');

  await editor.locator('.cm-content td', { hasText: '10-inbox' }).click({ button: 'right' });
  expect((await rows()).slice(5)).toEqual([
    'Insert row above', 'Insert row below', 'Insert column left', 'Insert column right', '—',
    'Delete row', 'Delete column', 'Delete table', '—',
    // req-596: the table copies as Markdown or as tab-separated text.
    'Copy table', 'Copy as text with tabs',
    '—', 'Formatting toolbar',
  ]);
  await shot(page, 'context-table');
  await page.keyboard.press('Escape');

  await editor.locator('.cm-content .cm-lp-link').first().click({ button: 'right' });
  expect(await rows()).toEqual(['Cut', 'Copy', 'Paste', 'Select all', '—', 'Open link', 'Edit link', 'Copy link', 'Remove link', '—', 'Formatting toolbar']);
  await shot(page, 'context-link');
  await page.keyboard.press('Escape');
});
