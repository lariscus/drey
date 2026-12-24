import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, expect, type Page } from './fixtures/drey';
import { viewSwitcher } from './fixtures/view-switcher';
import { tabSelector } from './fixtures/tabs';

/**
 * The view API (SDK 1.124, req-745), end to end on the bundled sample
 * plugin's two views: one on the frame (its docks and its document area drawn
 * by the host from a description) and one in the whole space (drawn by the
 * plugin). Each has a tab in the title bar and a switcher in the rail's lower
 * group, pressed together while it is open.
 */
const repoRoot = path.resolve(__dirname, '..');
if (!fs.existsSync(path.join(repoRoot, 'dist-electron', 'plugins', 'sample', 'plugin.json'))) {
  throw new Error('dist-electron/plugins/sample is missing — run `npm run e2e` (it builds the sample plugin via DREY_BUILD_SAMPLE_PLUGINS=1).');
}

const tab = (page: Page, label: string) => page.locator('app-view-switcher .vs-seg[role="tab"]', { hasText: label });
const switcher = (page: Page, id: string) => page.locator(`app-rail .views [data-rail-item="sample:view:${id}"]`);
const toggle = (page: Page, side: string) => page.locator(`app-titlebar [data-dock-toggle="${side}"]`);

test.describe('plugin views (SDK 1.124)', () => {
  // Re-enable the bundled sample plugin (the fixture default disables it).
  test.use({ appConfig: { plugins: { disabled: [] } } });

  test('a view on the frame: its tab and its switcher pressed together, its strips exactly its panels, its toggles by its declaration', async ({ page }) => {
    const views = viewSwitcher(page);
    await views.waitFor('Sample frame');
    await expect(switcher(page, 'sample.frame')).toHaveAttribute('aria-label', 'Sample frame');
    await expect(tab(page, 'Sample frame').locator('app-icon')).toBeVisible();

    await switcher(page, 'sample.frame').click();
    await views.expectCurrent('Sample frame');
    await expect(tab(page, 'Sample frame')).toHaveClass(/\bon\b/);
    await expect(switcher(page, 'sample.frame')).toHaveClass(/\bon\b/);

    // Left: Files only; right: the sample panel only; no bottom dock, so its toggle is disabled.
    await expect(page.locator('app-dock[side="left"] app-dock-strip [data-widget]')).toHaveCount(1);
    await expect(page.locator('app-dock[side="right"] app-dock-strip [data-widget]')).toHaveCount(1);
    await expect(toggle(page, 'left')).toBeEnabled();
    await expect(toggle(page, 'right')).toBeEnabled();
    await expect(toggle(page, 'bottom')).toBeDisabled();
    // Its document area opened the clock it names.
    await expect(page.locator(tabSelector(), { hasText: 'Sample clock' })).toBeVisible();

    // Never renamable, never closable.
    await views.open();
    await expect(views.command('Rename')).toBeDisabled();
    await expect(views.command('Delete')).toBeDisabled();
    await views.close();

    await tab(page, 'Notes').click();
    await expect(switcher(page, 'sample.frame')).not.toHaveClass(/\bon\b/);
  });

  test('a view in the whole space: drawn by the plugin with the size the host reports, the dock toggles disabled', async ({ page }) => {
    const views = viewSwitcher(page);
    await views.waitFor('Sample space');
    await switcher(page, 'sample.space').click();
    await views.expectCurrent('Sample space');
    await expect(switcher(page, 'sample.space')).toHaveClass(/\bon\b/);

    const line = page.locator('app-view-space [data-sample-space="size"]');
    await expect(line).toBeVisible();
    await expect(line).toHaveText(/\d+ × \d+ px/);
    await expect(page.locator('app-dock[side="left"]')).toBeHidden();
    for (const side of ['left', 'bottom', 'right']) {
      await expect(toggle(page, side)).toBeDisabled();
    }

    // Away and back: the plugin's DOM stays mounted, hidden in between.
    await tab(page, 'Notes').click();
    await expect(page.locator('app-view-space')).toBeHidden();
    await tab(page, 'Sample space').click();
    await expect(line).toBeVisible();
  });
});
