import { test, expect, type Page } from './fixtures/drey';
import { expectActiveNote } from './fixtures/active-note';
import { setEditorMode } from './fixtures/editor-mode';

/**
 * req-440 / req-468 in the running app: View mode's menu changes no text; the menu acts on what
 * the click is on -- the table group in a table, the link group on a link, no formatting and no
 * note actions; its one row beyond the click is *Formatting toolbar*, which pins or releases the
 * strip (req-728); Enter in the toolbar's Text color picker picks the colour and never reaches the
 * editor.
 */
const NOTE_PATH = 'Gameplay files.md';
const NOTE = ['Gameplay files: js/physics.js; js/basket.js; js/cart.js; js/acorns.js;', '', 'Tests: tests/physics.test.js; tests/core.test.js;', '', 'The loop starts when the player launches the cart.', ''].join('\n');
const TABLE_PATH = 'Phases.md';
const TABLE_NOTE = ['See [ADR-0076](https://example.com/adr) for the format.', '', '| Phase | Folder |', '| --- | --- |', '| Inbox | 10-inbox |', ''].join('\n');

test.use({
  seedVault: { [NOTE_PATH]: NOTE, [TABLE_PATH]: TABLE_NOTE },
  appConfig: { llm: { enabled: true, provider: 'openai-compat', baseUrl: 'http://127.0.0.1:9/v1', apiKey: null, model: 'tool-model' }, spellcheck: { enabled: false } },
});

/** The strip is off unless pinned (req-728): `Ctrl+F1` pins it for a test that needs its buttons. */
async function pinStrip(page: Page): Promise<void> {
  await page.keyboard.press('Control+F1');
  await expect(page.locator('app-editor .chrome .strip > button').first()).toBeVisible();
}

/** Drags a mouse selection over `text` (it may span several text nodes); returns its middle. */
async function selectInEditor(page: Page, text: string): Promise<{ x: number; y: number }> {
  const measure = (): Promise<{ x1: number; y1: number; x2: number; y2: number } | null> => page.evaluate((needle) => {
    for (const line of document.querySelectorAll('app-editor .cm-content .cm-line')) {
      const nodes: Text[] = [];
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
        nodes.push(node as Text);
      }
      const at = nodes.map((node) => node.data).join('').indexOf(needle);
      if (at === -1) {
        continue;
      }
      const locate = (offset: number): [Text, number] => {
        let rest = offset;
        for (const node of nodes) {
          if (rest <= node.data.length) {
            return [node, rest];
          }
          rest -= node.data.length;
        }
        return [nodes[nodes.length - 1]!, nodes[nodes.length - 1]!.data.length];
      };
      const range = document.createRange();
      range.setStart(...locate(at));
      range.setEnd(...locate(at + needle.length));
      const rects = range.getClientRects();
      const first = rects[0]!;
      const last = rects[rects.length - 1]!;
      return { x1: first.left + 1, y1: first.top + first.height / 2, x2: last.right - 1, y2: last.top + last.height / 2 };
    }
    return null;
  }, text);
  // The column settles after the note opens (docks, scrollbar): measure until two reads agree.
  let box = await measure();
  for (let tries = 0; tries < 20; tries++) {
    await page.waitForTimeout(50);
    const again = await measure();
    if (JSON.stringify(again) === JSON.stringify(box)) {
      break;
    }
    box = again;
  }
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x1, box!.y1);
  await page.mouse.down();
  await page.mouse.move(box!.x2, box!.y2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe(text);
  return { x: (box!.x1 + box!.x2) / 2, y: box!.y1 };
}

const menuRows = (page: Page): Promise<string[]> =>
  page
    .locator('app-editor-context-menu .ctx-menu > button')
    .evaluateAll((buttons) => buttons.map((b) => b.querySelector('.lbl')?.textContent?.trim() ?? ''));

async function openNote(page: Page, path = NOTE_PATH): Promise<void> {
  await page.locator('app-dock[side="left"] .node.file', { hasText: path }).click();
  await expectActiveNote(page, path);
  // The note's text, not the tab's previous content: the selection helper reads the lines at once.
  await expect(page.locator('app-editor .cm-content .cm-line').first()).toContainText(path === NOTE_PATH ? 'Gameplay files' : 'See');
}

test('View mode: the menu offers only what leaves the text alone, the strip\'s pin included', async ({ page }) => {
  await openNote(page);
  await setEditorMode(page.locator('app-editor').first(), 'view');
  const at = await selectInEditor(page, 'js/basket.js; js/cart.js');
  await page.mouse.click(at.x, at.y, { button: 'right' });
  await expect(page.locator('app-editor-context-menu .ctx-menu')).toBeVisible();
  expect(await menuRows(page)).toEqual(['Copy', 'Select all', 'Comment']);
});

test('in a table the menu offers the table operations, on a link the link actions, and the strip\'s row closes both', async ({ page }) => {
  await openNote(page, TABLE_PATH);
  const editor = page.locator('app-editor').first();
  // The rendered table: a right-click on a body cell maps back to its source row.
  const cell = editor.locator('.cm-content td', { hasText: '10-inbox' });
  await expect(cell).toBeVisible();
  await cell.click({ button: 'right' });
  await expect(page.locator('app-editor-context-menu .ctx-menu')).toBeVisible();
  expect(await menuRows(page)).toEqual([
    'Cut', 'Copy', 'Paste', 'Select all',
    'Insert row above', 'Insert row below', 'Insert column left', 'Insert column right',
    'Delete row', 'Delete column', 'Delete table',
    'Copy table', 'Copy as text with tabs',
    'Formatting toolbar', // req-728: the menu's last row
  ]);
  await page.locator('app-editor-context-menu .ctx-menu > button', { hasText: 'Insert row below' }).click();
  await expect(page.locator('app-editor-context-menu .ctx-menu')).toHaveCount(0);
  // The new row puts the caret in the table, which shows its source: step out before the next click.
  await page.keyboard.press('Control+Home');
  await expect(editor.locator('.cm-content tr')).toHaveCount(3);

  // On the link: Open, Edit, Copy, Remove link -- and nothing to format.
  const link = editor.locator('.cm-content .cm-lp-link').first();
  await link.click({ button: 'right' });
  await expect(page.locator('app-editor-context-menu .ctx-menu')).toBeVisible();
  expect(await menuRows(page)).toEqual(['Cut', 'Copy', 'Paste', 'Select all', 'Open link', 'Edit link', 'Copy link', 'Remove link', 'Formatting toolbar']);
  await page.locator('app-editor-context-menu .ctx-menu > button', { hasText: 'Remove link' }).click();
  await expect(editor.locator('.cm-content .cm-lp-link')).toHaveCount(0);
  await expect(editor.locator('.cm-content .cm-line').first()).toHaveText('See ADR-0076 for the format.');
});

test('*Formatting toolbar*, the menu\'s last row, pins and releases the strip and stores the choice (req-728)', async ({ page }) => {
  await openNote(page);
  const editor = page.locator('app-editor').first();
  const strip = editor.locator('.chrome .strip > button');
  const menu = page.locator('app-editor-context-menu .ctx-menu');
  const toggle = menu.locator('.toolbar-toggle');
  await expect(strip).toHaveCount(0); // off unless pinned: a profile that never moved the switch

  await editor.locator('.cm-content .cm-line').first().click({ button: 'right' });
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute('role', 'menuitemcheckbox');
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(toggle.locator('.ctx-key')).toHaveText('Ctrl F1');
  await toggle.click();
  await expect(menu).toHaveCount(0);
  await expect(strip.first()).toBeVisible();

  // Pinned, the row is checked; a click releases the strip, and the stored choice follows.
  await editor.locator('.cm-content .cm-line').first().click({ button: 'right' });
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(toggle.locator('.ck svg')).toBeVisible();
  await toggle.click();
  await expect(strip).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('drey.editor') ?? '{}').toolbar)).toBe(false);
});

test('Ctrl+F1 pins and releases the strip (req-728)', async ({ page }) => {
  await openNote(page);
  const strip = page.locator('app-editor .chrome .strip > button');
  await expect(strip).toHaveCount(0);
  await pinStrip(page);
  // `data-item` is on the strip's button itself (not on something inside it).
  await expect(page.locator('app-editor .chrome .strip > button[data-item="bold"]')).toHaveCount(1);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('drey.editor') ?? '{}').toolbar)).toBe(true);
  await page.keyboard.press('Control+F1');
  await expect(strip).toHaveCount(0);
});

test('Enter in the Text color picker picks the colour and never reaches the editor', async ({ page }) => {
  await openNote(page);
  const editor = page.locator('app-editor').first();
  await pinStrip(page); // the strip is off unless pinned (req-728)
  await selectInEditor(page, 'js/basket.js; js/cart.js');
  await editor.locator('app-markdown-toolbar button[aria-label="Text color"]').click();
  await expect(page.locator('app-markdown-toolbar .colour-menu app-text-colour-picker button[aria-label="No color"]')).toBeFocused();
  await page.keyboard.press('ArrowRight'); // wraps to Red
  await page.keyboard.press('Enter');
  await expect(page.locator('app-markdown-toolbar .colour-menu')).toHaveCount(0);
  await expect(editor.locator('.cm-content .cm-line').first()).toHaveText('Gameplay files: js/physics.js; [js/basket.js; js/cart.js]{.red}; js/acorns.js;');
  await expect(editor.locator('.cm-content .cm-line')).toHaveCount(6); // no line break slipped in
  await page.keyboard.press('Control+s');
  await page.waitForTimeout(300);
});
