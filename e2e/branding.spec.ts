import { test, expect } from './fixtures/drey';

/** The title bar carries no logo; the About pane keeps the mark. */
test('the About pane has the mark, the copyright holder and lowercase "drey"', async ({ page }) => {
  await page.keyboard.press('Control+,');
  await page.locator('app-settings .category', { hasText: 'About' }).click();

  // req-491: the facts are the Application card's rows.
  const facts = page.locator('app-settings-about [data-settings-section="application"]');
  await expect(facts).toContainText('drey');
  await expect(facts).toContainText('© 2026 Henrik Puls');
  await expect(page.locator('app-settings-about .app-mark')).toHaveJSProperty('naturalWidth', 512);
  await expect(page.locator('app-settings-about')).toContainText('Drey is licensed under');

  await page.locator('app-settings-about').screenshot({ path: 'test-results/about.png' });
});
