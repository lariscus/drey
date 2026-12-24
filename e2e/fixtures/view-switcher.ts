import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Drives the title bar's views (req-434): a segment per view, the active one
 * marked `.on`. `open()` opens the views menu with the chevron: the views as
 * `menuitemradio` items, then the view commands.
 */
export class ViewSwitcherDriver {
  readonly trigger: Locator;
  readonly menu: Locator;

  constructor(private readonly page: Page) {
    this.trigger = page.locator('app-view-switcher .vs-seg.on');
    this.menu = page.locator('app-view-switcher .ctx-menu');
  }

  /** The menu item of one view (exact label). */
  item(label: string): Locator {
    return this.menu.locator('[role="menuitemradio"]').filter({ hasText: new RegExp(`^\\s*${escape(label)}\\s*$`) });
  }

  /** The menu's command row with this text (Save layout, Reset to saved layout, …). */
  command(label: string): Locator {
    return this.menu.locator('[role="menuitem"]', { hasText: label });
  }

  async open(): Promise<void> {
    if ((await this.menu.count()) === 0) {
      await this.page.locator('app-view-switcher .vs-menu-btn').click();
    }
    await expect(this.menu).toBeVisible();
  }

  async close(): Promise<void> {
    if ((await this.menu.count()) > 0) {
      await this.page.keyboard.press('Escape');
    }
    await expect(this.menu).toHaveCount(0);
  }

  /** Switches to the view (its segment, or the more menu) and waits until it is the active one. */
  async pick(label: string): Promise<void> {
    const segment = this.page.locator('app-view-switcher .vs-seg[role="tab"]').filter({ hasText: new RegExp(`^\\s*${escape(label)}\\s*$`) });
    if ((await segment.count()) > 0) {
      await segment.click();
    } else {
      await this.open();
      await this.item(label).click();
    }
    await expect(this.trigger.locator('.vs-name')).toHaveText(label);
  }

  /** Waits until the switcher offers this view (a preset registers late). */
  async waitFor(label: string, timeout = 30_000): Promise<void> {
    await expect(async () => {
      await expect(this.trigger).toBeVisible({ timeout: 1_000 });
      await this.open();
      try {
        await expect(this.item(label)).toHaveCount(1, { timeout: 1_000 });
      } finally {
        await this.close();
      }
    }).toPass({ timeout });
  }

  /** Waits until the switcher offers exactly these views, in this order. */
  async expectViews(labels: readonly string[], timeout = 30_000): Promise<void> {
    await expect(async () => {
      await expect(this.trigger).toBeVisible({ timeout: 1_000 });
      await this.open();
      try {
        await expect(this.menu.locator('[role="menuitemradio"]')).toHaveText([...labels], { timeout: 1_000 });
      } finally {
        await this.close();
      }
    }).toPass({ timeout });
  }

  /** Asserts the current view. */
  async expectCurrent(label: string): Promise<void> {
    await expect(this.trigger.locator('.vs-name')).toHaveText(label);
  }
}

export const viewSwitcher = (page: Page): ViewSwitcherDriver => new ViewSwitcherDriver(page);

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
