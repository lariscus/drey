import { expect, type Page } from '@playwright/test';

/**
 * Opens one of the title bar's menus: the menu button, then the
 * named row of its list, whose submenu then shows beside it (`.mb-sub`).
 */
export async function openMenu(page: Page, name: 'File' | 'Edit' | 'Selection' | 'View' | 'Help'): Promise<void> {
  const list = page.locator('app-menu-button .mb-list');
  const sub = page.locator('app-menu-button .mb-sub');
  // The list re-renders while it opens or after a row closed it (the row detaches under the click): each
  // attempt looks at the state again instead of trusting the one before, until the submenu is there.
  await expect(async () => {
    if (!(await list.isVisible())) {
      await page.locator('app-menu-button .mb-btn').click({ timeout: 2_000 });
    }
    await list.locator('.menu-label', { hasText: name }).click({ timeout: 2_000 });
    await sub.waitFor({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}
