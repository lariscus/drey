import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { test, expect, reloadApp } from './fixtures/drey';
import { expectActiveNote } from './fixtures/active-note';

/**
 * A plugin panel whose header names the open workspace with the switcher of Files (SDK 1.226), on the sample plugin:
 * wide, narrow, with a long name, as a tab, with the keyboard, and with a workspace whose folder is not there. A switch
 * from the panel changes Files too, and asks about unsaved text first.
 *
 * Writes `panel-switcher-*.png` to `FID_OUT` (default `test-results/fidelity`).
 */
const OUT = process.env['FID_OUT'] ?? path.resolve(__dirname, '..', 'test-results', 'fidelity');
const LONG = 'Kitchen planner for the whole house and garden';

async function create(page: Page, name: string, mainFolder: string): Promise<string> {
  fs.mkdirSync(mainFolder, { recursive: true });
  fs.writeFileSync(path.join(mainFolder, 'plan.md'), `# ${name}\n`);
  const made = await page.evaluate((r) => window.dreyApi.createWorkspace({ ...r, folders: [], readOnlyFolders: [], existingFolder: true }), { name, mainFolder });
  expect(made).toMatchObject({ ok: true });
  return (made as { id: string }).id;
}

const sample = (page: Page): Locator => page.locator('app-dock app-panel-frame', { has: page.locator('.head .title', { hasText: /^Sample$/ }) }).first();
const nameIn = (panel: Locator): Locator => panel.locator('.head [data-project-switcher] .project-name');
const filesOf = (page: Page): Locator => page.locator('app-dock app-panel-frame', { has: page.locator('app-files-panel') }).first();

async function shoot(target: Locator | Page, name: string): Promise<void> {
  fs.mkdirSync(OUT, { recursive: true });
  await target.screenshot({ path: path.join(OUT, `panel-switcher-${name}.png`) });
}

/** Drags the splitter of the right dock until the panel has this width. */
async function setWidth(page: Page, panel: Locator, width: number): Promise<void> {
  const box = (await panel.boundingBox())!;
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x - 1, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - width, y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => Math.abs((await panel.boundingBox())!.width - width)).toBeLessThan(6);
}

for (const theme of ['dark', 'light'] as const) {
  test.describe(`the workspace switcher in a plugin panel, ${theme}`, () => {
    test.use({
      launchArgs: ['--force-device-scale-factor=1'],
      appConfig: { appearance: { theme }, spellcheck: { enabled: false }, plugins: { disabled: ['browser', 'drawio', 'ocr'] } },
    });

    test(`names the workspace and switches it (${theme})`, async ({ page, vaultDir }) => {
      test.setTimeout(180_000);
      await page.setViewportSize({ width: 1280, height: 860 });
      const root = path.join(path.dirname(vaultDir), 'Workspaces');

      // Before the first workspace the switcher stands there, greyed, with the reason.
      const none = sample(page).locator('.head [data-project-switcher].missing');
      await expect(none).toHaveAttribute('aria-label', 'No workspace is open.');
      await shoot(page, `none-${theme}`);

      const garden = await create(page, 'Garden', path.join(root, 'Garden'));
      await create(page, LONG, path.join(root, 'Kitchen'));
      await page.evaluate((id) => window.dreyApi.switchWorkspace(id), garden);
      await reloadApp(page);
      await page.emulateMedia({ reducedMotion: 'reduce' });

      const panel = sample(page);
      await expect(nameIn(panel)).toHaveText('Garden');
      await expect(nameIn(filesOf(page))).toHaveText('Garden');
      await shoot(page, `wide-${theme}`);

      // The keyboard: Enter opens on the open workspace, Escape gives the focus back, the arrows walk.
      const button = panel.locator('.head [data-project-switcher]');
      await button.focus();
      await page.keyboard.press('Enter');
      await expect(panel.locator('.ws-row.current')).toBeFocused();
      const opened = (await panel.locator('.ws-menu').boundingBox())!;
      expect(opened.x + opened.width).toBeLessThanOrEqual(1280);
      await shoot(page, `menu-${theme}`);
      await page.keyboard.press('Escape');
      await expect(button).toBeFocused();

      // The switch from the panel is the switch of Files.
      await page.keyboard.press('Enter');
      await expect(panel.locator('.ws-row.current')).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await expect(panel.locator('.ws-row', { hasText: LONG })).toBeFocused();
      await Promise.all([page.waitForEvent('load'), page.keyboard.press('Enter')]);
      await expect(nameIn(panel)).toHaveText(LONG, { timeout: 30_000 });
      await expect(nameIn(filesOf(page))).toHaveText(LONG);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      // Files names it in its head too: shortened in one row, with its arrow and its controls in sight.
      const files = await filesOf(page).evaluate((panelEl) => {
        const head = panelEl.querySelector('.head')!;
        const right = head.getBoundingClientRect().right;
        const parts = [...head.querySelectorAll('[data-project-switcher] app-icon, .head-actions button')];
        return { parts: parts.length > 1, inside: parts.every((part) => part.getBoundingClientRect().right <= right), row: (head as HTMLElement).offsetHeight };
      });
      expect(files).toEqual({ parts: true, inside: true, row: 32 });
      await shoot(page, `long-${theme}`);

      // Unsaved text is asked about first; staying keeps the workspace.
      await filesOf(page).locator('.node', { hasText: 'plan.md' }).first().click();
      await expectActiveNote(page, 'plan.md');
      await page.locator('app-editor .cm-content').first().click();
      await page.keyboard.type('new ');
      await button.click();
      await panel.locator('[data-workspace="garden"]').click();
      const question = page.locator('.dialog', { hasText: 'Some tabs have unsaved changes. Save them before switching?' });
      await expect(question).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(question).toHaveCount(0);
      await expect(nameIn(panel)).toHaveText(LONG);

      // The narrowest dock: the name is shortened, nothing leaves the header, and its tooltip has the whole name.
      await setWidth(page, panel, 180);
      const fits = await nameIn(panel).evaluate((name) => {
        const head = name.closest('.head')!.getBoundingClientRect();
        const own = name.closest('button')!.getBoundingClientRect();
        return { shortened: name.scrollWidth > name.clientWidth, inside: own.right <= head.right && own.left >= head.left };
      });
      expect(fits).toEqual({ shortened: true, inside: true });
      await button.hover();
      await expect(page.locator('.tooltip')).toContainText(LONG);
      await shoot(page, `narrow-${theme}`);

      // As a tab the header of the tab has it, and the menu opens at its button.
      await panel.locator('.head .title').click({ button: 'right' });
      await panel.locator('.ctx-menu button', { hasText: 'Open as a tab' }).click();
      const tab = page.locator('app-panel-tab');
      const tabButton = tab.locator('[data-project-switcher]');
      await tabButton.click();
      const at = (await tabButton.boundingBox())!;
      const menu = (await tab.locator('.ws-menu').boundingBox())!;
      expect(Math.abs(menu.x - at.x)).toBeLessThan(2);
      expect(Math.abs(menu.y - (at.y + at.height + 4))).toBeLessThan(2);
      await shoot(page, `tab-${theme}`);
      await page.keyboard.press('Escape');

      await tab.locator('[aria-label="Back to the dock"]').click();

      // The folder is gone: the name stays, greyed, with the reason.
      fs.renameSync(path.join(root, 'Kitchen'), path.join(root, 'Elsewhere'));
      await reloadApp(page);
      const greyed = panel.locator('[data-project-switcher].missing');
      await expect(greyed).toHaveAttribute('aria-label', /not on this device/, { timeout: 30_000 });
      await expect(greyed.locator('.project-name')).toHaveText(LONG);
      await shoot(page, `missing-${theme}`);
    });
  });
}
