import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { test, expect } from './fixtures/drey';

/**
 * req-603: in a narrow Settings pane a row whose control is a long inline
 * group (the Highlight colour swatches, the workspace colours) keeps its name
 * readable on one line; the group drops under the name and wraps there
 * instead of squeezing the name to one letter per line.
 *
 * The pane is narrowed on the page (`.pane` max-width), as a split editor
 * area narrows it. With `DREY_FIDELITY_SHOTS=1` it writes
 * `settings-row-narrow-<dark|light>.png` to `FID_OUT` (default
 * `test-results/fidelity`).
 */

const SHOTS = !!process.env['DREY_FIDELITY_SHOTS'];
const OUT = process.env['FID_OUT'] ?? path.resolve(__dirname, '..', 'test-results', 'fidelity');

test.use({
  seedVault: { 'notes.md': '# Notes\n' },
  launchArgs: ['--force-device-scale-factor=1'],
});

interface RowShape {
  key: string;
  nameLines: number;
  nameClipped: boolean;
  ctlInside: boolean;
}

/** Every row of the open page: on how many lines its name is drawn, and whether its control stays inside the row. */
async function shapes(page: Page, host: string): Promise<RowShape[]> {
  return page.evaluate(
    (h) =>
      Array.from(document.querySelectorAll<HTMLElement>(`${h} .sc-row`))
        .filter((row) => row.offsetParent !== null)
        .map((row) => {
          const name = row.querySelector<HTMLElement>('.sc-name');
          const range = document.createRange();
          if (name) {
            range.selectNodeContents(name);
          }
          const tops = new Set(Array.from(range.getClientRects()).map((r) => Math.round(r.top)));
          const box = row.getBoundingClientRect();
          const items = Array.from(row.querySelectorAll<HTMLElement>('.sc-ctl *')).map((el) => el.getBoundingClientRect());
          return {
            key: row.dataset['settingKey'] ?? '',
            nameLines: tops.size,
            nameClipped: !!name && name.scrollWidth > name.clientWidth + 1,
            ctlInside: items.every((r) => r.width === 0 || (r.left >= box.left - 1 && r.right <= box.right + 1)),
          };
        }),
    host,
  );
}

async function narrow(page: Page, width: number): Promise<void> {
  await page.evaluate((w) => {
    for (const pane of Array.from(document.querySelectorAll<HTMLElement>('app-settings .pane'))) {
      pane.style.maxWidth = `${w}px`;
    }
  }, width);
  await page.waitForTimeout(200);
}

test('req-603: a narrow pane keeps every row name on one line and wraps the swatches', async ({ page }) => {
  test.setTimeout(120_000);
  for (const theme of ['dark', 'light'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await page.keyboard.press('Control+,');
    await page.locator('app-settings .category', { hasText: 'Appearance' }).first().click();
    await expect(page.locator('app-settings-appearance')).toBeVisible();
    await page.evaluate((t) => {
      document.documentElement.dataset['theme'] = t;
    }, theme);
    await narrow(page, 380);

    const accent = page.locator('app-settings-appearance [data-setting-key="accent"]');
    const name = await accent.locator('.sc-name').boundingBox();
    const swatches = await accent.locator('.swatches').boundingBox();
    expect(name && swatches).toBeTruthy();
    // The swatches sit under the name, not beside it.
    expect(swatches!.y).toBeGreaterThanOrEqual(name!.y + name!.height - 1);

    for (const r of await shapes(page, 'app-settings-appearance')) {
      expect(r.nameLines, `${theme}: ${r.key} name on one line`).toBe(1);
      expect(r.nameClipped, `${theme}: ${r.key} name not clipped`).toBe(false);
      expect(r.ctlInside, `${theme}: ${r.key} control inside its row`).toBe(true);
    }

    // So narrow that one line of swatches no longer fits: they wrap inside the row.
    await narrow(page, 220);
    const rows = new Set(
      (await accent.locator('.swatch').evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().top)))),
    );
    expect(rows.size).toBeGreaterThan(1);
    for (const r of await shapes(page, 'app-settings-appearance')) {
      expect(r.ctlInside, `${theme} 220: ${r.key} control inside its row`).toBe(true);
    }

    await narrow(page, 380);
    if (SHOTS) {
      fs.mkdirSync(OUT, { recursive: true });
      await accent.locator('xpath=ancestor::app-set-card[1]').screenshot({ path: path.join(OUT, `settings-row-narrow-${theme}.png`) });
    }

    // The workspace colours behave the same way.
    await page.locator('app-settings .category', { hasText: 'Workspace' }).first().click();
    const wsColor = page.locator('[data-setting-key="workspace.color"]');
    if ((await wsColor.count()) > 0) {
      await narrow(page, 300);
      for (const r of (await shapes(page, 'app-settings')).filter((s) => s.key === 'workspace.color')) {
        expect(r.nameLines, `${theme}: workspace colour name on one line`).toBe(1);
        expect(r.ctlInside, `${theme}: workspace colours inside their row`).toBe(true);
      }
    }
    await page.keyboard.press('Escape');
    await expect(page.locator('app-settings')).toHaveCount(0);
  }
});
