import { test, expect } from './fixtures/drey';
import { tabSelector, stripSelector } from './fixtures/tabs';

/**
 * req-626 / req-627:
 * the + after a pane's last tab opens a new note there, and Settings ->
 * Appearance -> Tabs switches plain opens from "replace the current tab"
 * to "a new tab". `SHOTS=<dir>` also writes the screenshots compared
 * against the board.
 */

test.use({
  seedVault: {
    'Meeting notes.md': '# Meeting notes\n\nAgenda for Thursday.\n',
    'Ideas.md': '# Ideas\n\nA list.\n',
    'Reference.md': '# Reference\n\nLinks.\n',
  },
});

const shots = process.env['SHOTS'];

test.describe('Editor tabs: the + and the open mode', () => {
  test('the + opens an untitled note in the pane; "A new tab" keeps the tab an open leaves', async ({ page }) => {
    const file = (name: string) => page.locator('app-dock[side="left"] .node.file', { hasText: name });
    const tabNames = page.locator(tabSelector(' .name'));

    if (shots) {
      await page.keyboard.press('Control+,');
      await page.locator('#app-theme').selectOption('dark');
      await page.keyboard.press('Escape');
    }

    // Today: the second plain open replaces the first (clean) tab.
    await file('Meeting notes.md').click();
    await file('Ideas.md').click();
    await expect(tabNames).toHaveText(['Ideas.md']);

    // The +: right after the last tab, opens untitled.md beside it.
    const plus = page.locator(stripSelector(' button.new-tab'));
    await expect(plus).toHaveAttribute('aria-label', 'New note');
    await plus.click();
    await expect(tabNames).toHaveText(['Ideas.md', 'untitled.md']);
    if (shots) {
      await page.locator(stripSelector()).first().screenshot({ path: `${shots}/tab-strip-dark.png` });
    }

    // Settings -> Appearance -> Tabs: A new tab.
    await page.keyboard.press('Control+,');
    const select = page.locator('#open-documents');
    await expect(select).toBeVisible();
    await select.selectOption('new-tab');
    if (shots) {
      await page.screenshot({ path: `${shots}/settings-dark.png` });
      await page.locator('#app-theme').selectOption('light');
      await page.screenshot({ path: `${shots}/settings-light.png` });
    }
    await page.keyboard.press('Escape');

    await file('Meeting notes.md').click();
    await file('Reference.md').click();
    await expect(tabNames).toHaveText(['Ideas.md', 'untitled.md', 'Meeting notes.md', 'Reference.md']);
    if (shots) {
      await plus.hover();
      await page.locator(stripSelector()).first().screenshot({ path: `${shots}/tab-strip-light.png` });
      await page.screenshot({ path: `${shots}/window-light.png` });
    }
  });
});
