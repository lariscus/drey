import type { Locator, Page } from '@playwright/test';
import { test, expect } from './fixtures/drey';

/**
 * ADR-0163: a document of a plugin takes comments with a note's cards. The sample plugin draws a plan, a report and a
 * Markdown view, with one list beside both, and keeps the threads in its main side.
 */

// The sample plugin is off in the other specs.
test.use({ launchArgs: ['--force-device-scale-factor=1'], appConfig: { plugins: { disabled: [] } } });

const plan = (page: Page): Locator => page.locator('.comment-page');
const cards = (page: Page): Locator => plan(page).locator('app-review-card');

async function openPlan(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1680, height: 900 });
  await page.keyboard.press('Control+Shift+P');
  await page.locator('.palette input').fill('>plan with comments');
  // The command is there once the plugin runs.
  await page.locator('.palette .item', { hasText: 'open the plan with comments' }).click();
  await expect(plan(page).locator('.cr')).toBeVisible({ timeout: 20_000 });
}

async function write(page: Page, words: string): Promise<void> {
  const field = cards(page).locator('textarea');
  await expect(field).toBeFocused();
  await page.keyboard.type(words);
  await page.keyboard.press('Enter');
  await expect(cards(page).filter({ hasText: words })).toBeVisible();
}

test('comments on a report and on drawn text stand beside them, survive a redraw, and lose the dot when they are sent', async ({ page }) => {
  test.setTimeout(120_000);
  await openPlan(page);
  await expect(plan(page)).not.toHaveClass(/has-lane/);
  await plan(page).locator('[data-part="new"] .cr-comment').click();
  await write(page, 'Who empties the queue when the window closes?');
  await plan(page).locator('[data-part="gone"] .cr-comment').click();
  await write(page, 'The menu still calls it.');
  await expect(plan(page).locator('.cr mark')).not.toHaveCount(0);

  // Drawn text: a selection, and the shortcut.
  const line = plan(page).locator('.cm-line', { hasText: 'Nothing is saved twice' });
  await line.click({ clickCount: 3 });
  await page.keyboard.press('Control+Alt+M');
  await write(page, 'Also when the file was renamed?');
  await expect(plan(page).locator('.cm-review-mark')).toHaveText(/Nothing is saved twice/);
  await expect(cards(page)).toHaveCount(3);
  await expect(cards(page).locator('.unsent')).toHaveCount(3);
  // Each card stands at its passage or below it, and none on another.
  const boxes = await Promise.all((await cards(page).all()).map((card) => card.boundingBox()));
  const tops = boxes.map((box) => box!.y).sort((a, b) => a - b);
  expect(new Set(tops).size).toBe(3);

  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(cards(page).locator('.unsent')).toHaveCount(0);

  // Half typed words, and the caret in them, outlive the narrow page, where the cards stand in the text.
  const card = cards(page).filter({ hasText: 'The menu still calls it.' });
  await card.click();
  await card.getByRole('button', { name: 'Reply' }).first().click();
  await expect(card.locator('textarea')).toBeFocused();
  await page.keyboard.type('Half a sen');
  await page.keyboard.press('ArrowLeft');
  await page.setViewportSize({ width: 1180, height: 900 });
  await expect(plan(page)).not.toHaveClass(/has-lane/);
  await expect(card.locator('textarea')).toHaveValue('Half a sen');
  await expect(card.locator('textarea')).toBeFocused();
  await page.keyboard.type('X');
  await expect(plan(page).locator('.cr [data-comment-slot]')).toHaveCount(2);
  await expect(plan(page).locator('.cm-review-inline app-review-card')).toHaveCount(1);
  await page.setViewportSize({ width: 1680, height: 900 });
  await expect(plan(page)).toHaveClass(/has-lane/);
  await expect(card.locator('textarea')).toHaveValue('Half a seXn');
  await expect(card.locator('textarea')).toBeFocused();
});
