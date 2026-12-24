import { expect, type Page } from '@playwright/test';

/**
 * Shows a dock panel and unfolds it. Since the calm-chrome docks (req-425 and later) a panel can
 * already be in the dock but folded to its head (the right dock's Comments, Outline, Assistant),
 * so a strip click would hide it: the icon is pressed only while the panel is not in the dock,
 * then a folded head is unfolded.
 */
export async function showDockPanel(page: Page, widget: string, title: string): Promise<void> {
  const button = page.locator(`app-dock-strip button[data-widget="${widget}"]`).first();
  await expect(button).toBeVisible({ timeout: 30_000 });
  if ((await button.getAttribute('aria-pressed')) !== 'true') {
    await button.click();
  }
  const expand = page.locator(`app-panel-frame button.chevron[aria-label="Expand ${title}"]`);
  if ((await expand.count()) > 0) {
    await expand.first().click();
  }
  await expect(page.locator(`app-panel-frame button.chevron[aria-label="Collapse ${title}"]`).first()).toBeVisible();
}
