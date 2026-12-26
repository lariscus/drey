import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures/drey';

/**
 * A table wider than the text column is shown wider on request: it reaches into
 * the free room on both sides, the text stays where it is, and the choice holds
 * through a cell edit and a switch to another tab and back.
 */
const HEADS = ['Release', 'Area', 'Owner', 'Status', 'Planned', 'Shipped', 'Open points', 'Risk', 'Next step'];
const ROW = ['2.4 Autumn', 'Editor core', 'Anna Berger', 'In review', '14 October', 'not yet', 'Keyboard order', 'Low for now', 'Second review'];
const line = (cells: readonly string[]): string => `| ${cells.join(' | ')} |`;
const NOTE = ['# Release plan', '', 'Where each area stands.', '', line(HEADS), line(HEADS.map(() => '---')), line(ROW), line(ROW), '', 'After the table.', ''].join('\n');

test.use({
  seedVault: { 'release-plan.md': NOTE, 'other.md': '# Other\n' },
  launchArgs: ['--force-device-scale-factor=1'],
});

const table = (page: Page): Locator => page.locator('app-editor .cm-content .lp-table');
const button = (page: Page): Locator => table(page).locator('.lp-width');
const overflow = (at: Locator): Promise<number> => at.evaluate((el) => el.scrollWidth - el.clientWidth);
const textLeft = async (page: Page): Promise<number> =>
  (await page.locator('app-editor .cm-line', { hasText: 'Where each area' }).boundingBox())!.x;

async function openNote(page: Page, name: string): Promise<void> {
  await page.locator('app-dock[side="left"] .node.file', { hasText: name }).dblclick();
}

test('a wide table grows beyond the column, and stays so', async ({ page, electronApp }) => {
  await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(1920, 1000));
  await openNote(page, 'release-plan.md');
  await expect(table(page).locator('table')).toBeVisible();
  await expect.poll(() => overflow(table(page))).toBeGreaterThan(0);

  // Scrolled sideways, the tools stay at the visible right edge.
  await table(page).evaluate((el) => (el.scrollLeft = el.scrollWidth));
  await table(page).hover();
  const edge = async (): Promise<number> => {
    const outer = (await table(page).boundingBox())!;
    const tools = (await table(page).locator('.lp-tools').boundingBox())!;
    return Math.round(outer.x + outer.width - (tools.x + tools.width));
  };
  await expect.poll(edge).toBeLessThanOrEqual(5);
  await expect.poll(edge).toBeGreaterThanOrEqual(0);

  const before = await textLeft(page);
  const top = (await table(page).boundingBox())!.y;
  await expect(button(page)).toHaveAttribute('aria-pressed', 'false');
  await button(page).focus();
  await page.keyboard.press('Enter');
  await expect(button(page)).toHaveAttribute('aria-pressed', 'true');
  await expect(button(page)).toHaveAttribute('title', 'Back to the text width');
  await expect.poll(() => overflow(table(page))).toBe(0);
  expect(await overflow(page.locator('app-editor .cm-scroller'))).toBe(0);
  expect(await textLeft(page)).toBe(before);
  expect((await table(page).boundingBox())!.y).toBe(top);

  await table(page).locator('td', { hasText: 'Anna Berger' }).first().click();
  const input = page.locator('app-editor .lp-cell-input');
  await input.fill('Ben Carter');
  await input.press('Enter');
  await input.press('Escape');
  await expect(table(page)).toContainText('Ben Carter');
  await expect(button(page)).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => overflow(table(page))).toBe(0);

  // A drag across cells still selects them.
  const from = (await table(page).locator('tr').nth(1).locator('td').nth(0).boundingBox())!;
  const to = (await table(page).locator('tr').nth(2).locator('td').nth(1).boundingBox())!;
  await page.mouse.move(from.x + 10, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 10, to.y + to.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(table(page).locator('.lp-cell-sel')).toHaveCount(4);

  await openNote(page, 'other.md');
  await expect(table(page)).toHaveCount(0);
  await page.locator('.tab', { hasText: 'release-plan' }).click();
  await expect(button(page)).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => overflow(table(page))).toBe(0);

  // Without room beside the column the button stays, greyed, with its reason.
  await electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setContentSize(700, 900));
  await expect(button(page)).toHaveAttribute('aria-disabled', 'true');
  await expect(button(page)).toHaveAttribute('title', 'No room beside the text');
});
