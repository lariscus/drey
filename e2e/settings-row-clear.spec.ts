import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { test, expect, refreshFiles, reloadApp } from './fixtures/drey';

/**
 * req-594: a settings row keeps its name and description clear of its
 * controls. The workspace Definition card's "Definition kept in" row shows the
 * definition file's path, one long word with no spaces; it wraps inside the
 * text column instead of running under the select and the Open file button.
 *
 * Measured at a narrow and a wide window in Dark. With `DREY_FIDELITY_SHOTS=1`
 * it writes `settings-row-<narrow|wide>-<before|after>.png` to `FID_OUT`
 * (default `test-results/fidelity`); "before" switches the wrap off on the
 * page to show the old layout.
 */

const SHOTS = !!process.env['DREY_FIDELITY_SHOTS'];
const OUT = process.env['FID_OUT'] ?? path.resolve(__dirname, '..', 'test-results', 'fidelity');

test.use({
  seedVault: { 'notes.md': '# Notes\n' },
  launchArgs: ['--force-device-scale-factor=1'],
});

async function resize(app: ElectronApplication, width: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, w) => {
    const win = BrowserWindow.getAllWindows()[0];
    win?.unmaximize();
    win?.setSize(w, 820);
  }, width);
}

/** Where each row's text ends and where its controls start, every row of the workspace's page in Settings → Workspace. */
async function measure(page: Page): Promise<Array<{ key: string; textRight: number; ctlLeft: number; besides: boolean }>> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('app-settings-vault .sc-row')).map((row) => {
      const text = row.querySelector<HTMLElement>('.sc-text');
      const ctl = row.querySelector<HTMLElement>('.sc-ctl');
      // The drawn text: a clipped line (`.sc-one-line`) ends at its box, other text where its glyphs end.
      const rects = Array.from(text?.children ?? []).flatMap((child) => {
        if (getComputedStyle(child).overflow === 'hidden') {
          return [child.getBoundingClientRect()];
        }
        const range = document.createRange();
        range.selectNodeContents(child);
        return Array.from(range.getClientRects());
      });
      const textRight = Math.max(Number.NEGATIVE_INFINITY, ...rects.map((r) => r.right));
      const textBottom = Math.max(Number.NEGATIVE_INFINITY, ...rects.map((r) => r.bottom));
      const box = ctl && ctl.childElementCount > 0 ? ctl.getBoundingClientRect() : null;
      // A narrow page drops a wide control under the text; only a control beside the text can be overlapped.
      return { key: row.dataset['settingKey'] ?? '', textRight, ctlLeft: box?.left ?? Number.POSITIVE_INFINITY, besides: !!box && box.top < textBottom };
    }),
  );
}

async function setWrap(page: Page, off: boolean): Promise<void> {
  await page.evaluate((o) => {
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('.settings-ui .sc-text'))) {
      if (o) {
        el.style.setProperty('overflow-wrap', 'normal');
      } else {
        el.style.removeProperty('overflow-wrap');
      }
    }
  }, off);
  await page.waitForTimeout(150);
}

test('req-594: a long description wraps inside the text column, never under the controls', async ({ page, electronApp, vaultDir }) => {
  test.setTimeout(180_000);
  await resize(electronApp, 1700);
  await refreshFiles(page);

  // One long word, as a real path is: no space or hyphen to break at.
  const main = path.join(path.dirname(vaultDir), 'projects', 'Delivery', 'NuttyExpressWagonRemasteredExtendedEditionNotesMainFolder');
  fs.mkdirSync(main, { recursive: true });
  const created = (await page.evaluate(
    (m) => window.dreyApi.createWorkspace({ name: 'Squirrels', mainFolder: m, existingFolder: true, folders: [], readOnlyFolders: [] }),
    main,
  )) as { ok: boolean };
  expect(created.ok).toBe(true);
  await reloadApp(page);
  await expect(page.locator('app-rail')).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => {
    document.documentElement.dataset['theme'] = 'dark';
  });

  await page.locator('app-titlebar button[aria-label="Hide right dock"]').click();
  await page.keyboard.press('Control+,');
  await page.locator('app-settings .category', { hasText: 'Workspace' }).first().click();
  // req-602: the definition row lives on the workspace's own page, opened from the list.
  await page.locator('app-settings-vault .ws-link', { hasText: 'Squirrels' }).click();
  await expect(page.locator('app-settings-vault app-workspace-page')).toBeVisible();
  const row = page.locator('app-settings-vault [data-setting-key="workspace.definition"]');
  await expect(row.locator('.sc-desc')).toContainText('workspace.md');

  for (const [name, width] of [['narrow', 1350], ['wide', 1700]] as const) {
    await resize(electronApp, width);
    await row.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const card = row.locator('xpath=ancestor::app-set-card[1]');
    if (SHOTS) {
      fs.mkdirSync(OUT, { recursive: true });
      await setWrap(page, true);
      await card.screenshot({ path: path.join(OUT, `settings-row-${name}-before.png`) });
      await setWrap(page, false);
      await card.screenshot({ path: path.join(OUT, `settings-row-${name}-after.png`) });
    }
    const rows = await measure(page);
    expect(rows.map((r) => r.key), name).toContain('workspace.definition');
    for (const r of rows.filter((m) => m.besides)) {
      expect(r.textRight, `${name}: ${r.key}`).toBeLessThanOrEqual(r.ctlLeft);
    }
  }
});
