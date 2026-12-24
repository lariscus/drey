import { test, expect, reloadApp } from './fixtures/drey';

/**
 * req-459: the title bar's bottom-dock button hides and shows the dock in every case — also when the
 * dock holds one panel, which has no icon strip to be closed into. The button's state is what is drawn.
 */

test.use({ seedVault: { 'Welcome.md': '# Welcome\n' }, launchArgs: ['--force-device-scale-factor=1'] });

test('the bottom-dock toggle hides and shows a dock with one panel, and its state follows what is drawn', async ({ page }) => {
  // The Calendar alone in the bottom dock, open.
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('drey.dock') ?? '{}') as { active: string; views: Record<string, { dock: Record<string, string[]>; open: Record<string, boolean> }> };
    const view = saved.views[saved.active]!;
    view.dock = { left: view.dock['left']!.filter((id) => id !== 'calendar'), right: view.dock['right']!, bottom: ['calendar'] };
    view.open['calendar'] = true;
    localStorage.setItem('drey.dock', JSON.stringify(saved));
  });
  await reloadApp(page);
  const bottom = page.locator('app-dock[side="bottom"]');
  await expect(bottom).toBeVisible({ timeout: 30_000 });

  await page.locator('button[aria-label="Hide bottom dock"]').click();
  // Folded, the dock stays mounted and is hidden, as a side dock is (D-184).
  await expect(bottom).toBeHidden();
  const show = page.locator('button[aria-label="Show bottom dock"]');
  await expect(show).toHaveAttribute('aria-expanded', 'false');

  await show.click();
  await expect(bottom).toBeVisible();
  await expect(page.locator('button[aria-label="Hide bottom dock"]')).toHaveAttribute('aria-expanded', 'true');
});
