import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, expect, type Page } from './fixtures/drey';
import { viewSwitcher } from './fixtures/view-switcher';

/**
 * req-606: switching a plugin off in Settings → Panels and plugins. The plugin's
 * UI leaves at once -- rail items, panels, settings pages, commands, status items --
 * the row says the rest takes effect after a restart, and a start with the plugin
 * off shows none of it either. Exercised with the sample plugin.
 */
const repoRoot = path.resolve(__dirname, '..');
if (!fs.existsSync(path.join(repoRoot, 'dist-electron', 'plugins', 'sample', 'plugin.json'))) {
  throw new Error('dist-electron/plugins/sample is missing — run `npm run e2e` (it builds the sample plugin).');
}

async function expectSample(page: Page, count: number): Promise<void> {
  await expect(page.locator('app-status-bar .slot', { hasText: 'Sample' })).toHaveCount(count);
}

async function openSettings(page: Page): Promise<void> {
  await page.keyboard.press('Control+,');
  await expect(page.locator('.category').first()).toBeVisible();
}

async function paletteHas(page: Page, label: string): Promise<boolean> {
  await page.keyboard.press('Control+Shift+P');
  await expect(page.locator('app-palette .palette')).toBeVisible();
  await page.keyboard.type(label);
  await page.waitForTimeout(250);
  const found = (await page.locator('app-palette .palette .item', { hasText: label }).count()) > 0;
  await page.keyboard.press('Escape');
  await expect(page.locator('app-palette .palette')).toHaveCount(0);
  return found;
}

test.describe('switching a plugin off (req-606)', () => {
  test.use({ appConfig: { plugins: { disabled: ['tickets'] } } });

  test('takes the plugin UI away at once and asks for a restart', async ({ page }) => {
    await expectSample(page, 1);
    // The sample plugin's views stand in the switcher beside the app's own.
    await viewSwitcher(page).expectViews(['Notes', 'Sample', 'Sample frame', 'Sample space'], 30_000);
    expect(await paletteHas(page, 'Sample: insert timestamp')).toBe(true);

    await openSettings(page);
    // No plugin here brings a part of Drey Service, so Settings has no page for it.
    await expect(page.locator('.category', { hasText: 'Drey Service' })).toHaveCount(0);
    await expect(page.locator('.category', { hasText: 'Sample plugin' })).toHaveCount(1);
    await page.locator('.category', { hasText: 'Panels and plugins' }).click();
    await expect(page.locator('[data-plugin-restart-hint]')).toHaveCount(0);

    await page.locator('#plugin-sample').click();

    // The row and the callout say the rest waits for the next start.
    await expect(page.locator('app-set-row', { has: page.locator('#plugin-sample') }).locator('[data-plugin-pending]')).toHaveText(
      'Takes effect after restart',
    );
    await expect(page.locator('[data-plugin-restart-hint]')).toBeVisible();

    // Its settings page is gone already.
    await expect(page.locator('.category', { hasText: 'Drey Service' })).toHaveCount(0);
    await expect(page.locator('.category', { hasText: 'Sample plugin' })).toHaveCount(0);

    await page.keyboard.press('Escape');
    await expectSample(page, 0);
    expect(await paletteHas(page, 'Sample: insert timestamp')).toBe(false);
  });
});

test.describe('a start with the plugin off (req-606)', () => {
  test.use({ appConfig: { plugins: { disabled: ['tickets', 'sample'] } } });

  test('shows none of its UI and no restart hint', async ({ page }) => {
    await expect(page.locator('app-rail')).toBeVisible();
    await expectSample(page, 0);
    expect(await paletteHas(page, 'Sample: insert timestamp')).toBe(false);

    await openSettings(page);
    await expect(page.locator('.category', { hasText: 'Drey Service' })).toHaveCount(0);
    await expect(page.locator('.category', { hasText: 'Sample plugin' })).toHaveCount(0);
    await page.locator('.category', { hasText: 'Panels and plugins' }).click();
    await expect(page.locator('#plugin-sample')).not.toBeChecked();
    await expect(page.locator('[data-plugin-pending]')).toHaveCount(0);
    await expect(page.locator('[data-plugin-restart-hint]')).toHaveCount(0);
  });
});
