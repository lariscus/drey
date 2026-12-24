import { test, expect, reloadApp } from './fixtures/drey';

/**
 * req-744: the bottom dock lays its open panels side by side, each at least 260 px wide; a panel opened while
 * the row is full takes the place of the open one farthest to the right, which closes to its icon.
 */

test.use({ seedVault: { 'Welcome.md': '# Welcome\n' }, launchArgs: ['--force-device-scale-factor=1'] });

test('the bottom dock shows its open panels side by side and gives way to one opened last', async ({ page }) => {
  // Calendar, Files and Outline in the bottom dock, all open.
  await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('drey.dock') ?? '{}') as {
      active: string;
      views: Record<string, { dock: Record<string, string[]>; open: Record<string, boolean>; foldedSides: string[] }>;
    };
    const view = saved.views[saved.active]!;
    const row = ['calendar', 'files', 'outline'];
    view.dock = {
      left: view.dock['left']!.filter((id) => !row.includes(id)),
      right: view.dock['right']!.filter((id) => !row.includes(id)),
      bottom: row,
    };
    for (const id of row) {
      view.open[id] = true;
    }
    view.foldedSides = view.foldedSides.filter((side) => side !== 'bottom');
    localStorage.setItem('drey.dock', JSON.stringify(saved));
  });
  await reloadApp(page);
  const bottom = page.locator('app-dock[side="bottom"]');
  await expect(bottom).toBeVisible({ timeout: 30_000 });

  // The row is as wide as the window leaves it: two panels of at least 260 px on one line, a splitter between.
  const shown = bottom.locator('app-panel-frame:not(.closed)');
  const strip = bottom.locator('app-dock-strip button[data-widget]');
  const capacity = await shown.count();
  expect(capacity).toBeGreaterThanOrEqual(1);
  expect(capacity).toBeLessThan(3);
  const boxes = await shown.evaluateAll((els) => els.map((el) => el.getBoundingClientRect()).map((r) => ({ x: r.x, y: r.y, w: r.width })));
  for (const box of boxes) {
    expect(box.w).toBeGreaterThanOrEqual(260);
    expect(box.y).toBe(boxes[0]!.y);
  }
  expect(boxes.map((b) => b.x)).toEqual([...boxes.map((b) => b.x)].sort((a, b) => a - b));
  if (capacity > 1) {
    await expect(bottom.locator('.row > .split')).toHaveCount(capacity - 1);
  }

  // Opening the icon of the panel squeezed out takes the place of the open one farthest to the right.
  const last = strip.nth(2);
  await expect(last).toHaveAttribute('aria-pressed', 'false');
  await last.click();
  await expect(last).toHaveAttribute('aria-pressed', 'true');
  await expect(shown).toHaveCount(capacity);
  await expect(strip.nth(capacity - 1)).toHaveAttribute('aria-pressed', 'false');
});
