import { test, expect } from './fixtures/drey';

/**
 * req-597: a table cell's formula shows its value in Live Preview and an
 * error shows `#ERR` with its reason; the cell editor shows the source; a
 * row added to an id column numbers itself.
 */
const EFFORT = [
  '# Effort',
  '',
  '| ID | Task | Hours |',
  '| --- | --- | --- |',
  '| 1 | Setup | 3 |',
  '| 2 | Build | 5 |',
  '|  | Total | =SUM(Hours) |',
  '|  | Check | =Nope |',
  '',
  'After the table.',
  '',
].join('\n');
// Starts with the table: the open puts the caret behind it, so it shows rendered (D-331).
const TASKS = ['| ID | Task | Hours |', '| --- | --- | --- |', '| 1 | Setup | 3 |', ''].join('\n');

test.use({ seedVault: { 'effort.md': EFFORT, 'tasks.md': TASKS } });

const TABLE = 'app-editor .cm-content .lp-table table';

test.describe('Table formulas (req-597)', () => {
  test('a formula shows its value, an error shows #ERR with its reason, and the source keeps both', async ({ page }) => {
    await page.locator('app-dock[side="left"] .node.file', { hasText: 'effort.md' }).click();
    const table = page.locator(TABLE);
    const total = table.locator('tr').nth(3).locator('td').nth(2);
    const check = table.locator('tr').nth(4).locator('td').nth(2);
    await expect(total).toHaveText('8');
    await expect(check).toHaveText('#ERR');
    await expect(check).toHaveAttribute('title', 'Unknown column');

    const input = page.locator('app-editor .lp-cell-input');
    await total.click();
    await expect(input).toHaveValue('=SUM(Hours)');
    await input.press('Escape');
    await expect(total).toHaveText('8');
    await check.click();
    await expect(input).toHaveValue('=Nope');
    await input.press('Escape');
  });

  test('Tab in the last cell adds a row with the next id and opens the cell after it', async ({ page }) => {
    await page.locator('app-dock[side="left"] .node.file', { hasText: 'tasks.md' }).click();
    const table = page.locator(TABLE);
    await table.locator('tr').nth(1).locator('td').nth(2).click();
    const input = page.locator('app-editor .lp-cell-input');
    await expect(input).toHaveValue('3');
    await input.press('Tab');
    const added = table.locator('tr').nth(2);
    await expect(added.locator('td').nth(0)).toHaveText('2');
    await expect(added.locator('td').nth(1).locator('input')).toHaveCount(1);
    await expect(input).toHaveValue('');
    await input.pressSequentially('Ship');
    await input.press('Tab');
    await expect(added.locator('td').nth(1)).toHaveText('Ship');
    await expect(added.locator('td').nth(2).locator('input')).toHaveCount(1);
  });

  test('Insert row below from the context menu numbers the new row too', async ({ page }) => {
    await page.locator('app-dock[side="left"] .node.file', { hasText: 'tasks.md' }).click();
    const table = page.locator(TABLE);
    await table.locator('tr').nth(1).locator('td').nth(2).click({ button: 'right' });
    await page.locator('app-editor-context-menu .ctx-menu > button', { hasText: 'Insert row below' }).click();
    await expect(page.locator('app-editor-context-menu .ctx-menu')).toHaveCount(0);
    // Leave the new row the caret sits in: unfocused, the table stays rendered either way.
    await page.keyboard.press('Control+End');
    await expect(table.locator('tr')).toHaveCount(3);
    await expect(table.locator('tr').nth(2).locator('td').nth(0)).toHaveText('2');
  });
});
