import { test, expect, type Page, reloadApp } from './fixtures/drey';
import { openMenu } from './fixtures/menu';
import { tabSelector } from './fixtures/tabs';

/**
 * The browser plugin (ADR-0044): the in-editor browser tab is no
 * longer a base feature -- it registers the `browser` doc kind, the
 * `browser.new` command and its File-menu row from the plugin. The native
 * `WebContentsView` itself is not asserted here (it floats above the DOM
 * and stays invisible in CI); what the spec proves is the seam: tab
 * creation through the plugin's command, the registry-driven chrome
 * (glyph, status line, pane body) and the session restore.
 */
test.describe('browser plugin', () => {
  async function openBrowserTab(page: Page): Promise<void> {
    await openMenu(page, 'File');
    await page.locator('app-menu-button .mb-sub .row', { hasText: 'New browser tab' }).click();
  }

  test('opens a browser tab through the plugin command and drives the seam', async ({ page }) => {
    await openBrowserTab(page);

    const tab = page.locator(tabSelector(), { hasText: 'New tab' });
    await expect(tab).toBeVisible();
    // No favicon yet -> the kind's fallback globe glyph (not an img).
    await expect(tab.locator('img.favicon')).toHaveCount(0);
    await expect(tab.locator('app-icon.favicon')).toBeVisible();

    // The pane body is the plugin's mounted chrome (toolbar + viewport).
    await expect(page.locator('.drey-browser-toolbar')).toBeVisible();
    await expect(page.locator('.drey-browser-viewport')).toBeVisible();
    // The status bar slot reads the kind's statusText (about:blank -> "New tab").
    await expect(page.locator('app-status-bar .count.url')).toHaveText('New tab');
  });

  test('a browser tab survives a reload through the session', async ({ page }) => {
    await openBrowserTab(page);
    await expect(page.locator('.drey-browser-toolbar')).toBeVisible();
    // The session layout save is debounced -- wait it out before reloading.
    await page.waitForTimeout(700);
    await reloadApp(page);

    // Plugins load first (bootstrap gating), then the session restores the
    // browser tab through the registry and the plugin recreates the tab.
    await expect(page.locator(tabSelector(), { hasText: 'New tab' })).toBeVisible();
    await expect(page.locator('.drey-browser-toolbar')).toBeVisible();
  });
});
