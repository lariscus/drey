import { test, expect } from './fixtures/drey';

/**
 * req-596: a rendered table cell is edited in place in Live Preview, and a
 * drag across cells copies them as a Markdown and an HTML table.
 */
const NOTE = ['# Quarter plan', '', '| Topic | Owner | Due |', '| --- | --- | --- |', '| [[Q3 plan]] | Anna | **Fri** |', '| Budget | Ben | 12.12. |', '', 'After the table.', ''].join(
  '\n',
);

test.use({ seedVault: { 'quarter-plan.md': NOTE } });

test.describe('Table cell editing (req-596)', () => {
  test.beforeEach(async ({ page }) => {
    await page.locator('app-dock[side="left"] .node.file', { hasText: 'quarter-plan.md' }).click();
    await expect(page.locator('app-editor .cm-content .lp-table table')).toBeVisible();
  });

  test('a click opens the cell with its raw source; Tab commits and moves on', async ({ page }) => {
    const table = page.locator('app-editor .cm-content .lp-table table');
    await table.locator('tr').nth(1).locator('td').nth(2).click();
    const input = page.locator('app-editor .lp-cell-input');
    await expect(input).toHaveValue('**Fri**');
    await input.press('End');
    await input.pressSequentially(' | Mon');
    await input.press('Tab');
    await expect(input).toHaveValue('Budget');
    await input.press('Escape');
    await expect(input).toHaveCount(0);
    await expect(table.locator('tr').nth(1).locator('td').nth(2)).toHaveText('Fri | Mon');
    await expect(page.locator('app-editor .cm-content')).not.toContainText('| --- |');
  });

  test('a drag across cells copies Markdown and HTML', async ({ page, electronApp }) => {
    const table = page.locator('app-editor .cm-content .lp-table table');
    // A drag across cells starts in an editor that has the focus, as it does after any click into the note. Opening the
    // file from the tree leaves the focus on the tree row in some runs; the first press then only focuses CodeMirror,
    // which puts the caret into the table and shows its source, and no rectangle follows. The caret goes below the table.
    await page.locator('app-editor .cm-content .cm-line', { hasText: 'After the table.' }).click();
    await expect(table).toBeVisible();
    // The drag's points are read from the layout: wait until the table stopped moving (a late widget measure or
    // a pane settling after the open shifts it, and the press would land beside the cell it was aimed at).
    let seen = '';
    await expect
      .poll(async () => {
        const now = JSON.stringify(await table.boundingBox());
        const still = now === seen;
        seen = now;
        return still;
      }, { intervals: [150] })
      .toBe(true);
    const from = await table.locator('tr').nth(0).locator('th').nth(0).boundingBox();
    const to = await table.locator('tr').nth(1).locator('td').nth(1).boundingBox();
    await page.mouse.move(from!.x + 10, from!.y + from!.height / 2);
    await page.mouse.down();
    await page.mouse.move(to!.x + 10, to!.y + to!.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect(table.locator('.lp-cell-sel')).toHaveCount(4);
    await electronApp.evaluate(({ clipboard }) => clipboard.writeText('SENTINEL'));
    await page.keyboard.press('Control+c');
    await expect
      .poll(() => electronApp.evaluate(({ clipboard }) => clipboard.readText()))
      .toBe('| Topic | Owner |\n| --- | --- |\n| [[Q3 plan]] | Anna |');
    const html = await electronApp.evaluate(async ({ clipboard }) => {
      const item = (await clipboard.read()).find((entry) => entry.types.includes('text/html'));
      return item === undefined ? '' : ((await item.getType('text/html')) as Blob).text();
    });
    expect(html).toContain('<th>Owner</th>');
    expect(html).toContain('<td>Anna</td>');
  });
});
