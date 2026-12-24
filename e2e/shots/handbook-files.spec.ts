/** Handbook: Git, earlier versions, a save conflict and diagrams. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Page } from '@playwright/test';
import { NUTTY_DIR, around, expect, makeWorkspaces, openNote, panel, settle, shoot, sourceControl, test } from './stage';

const SMALL = { width: 1150, height: 600 };

const leftDock = (page: Page) => page.locator('app-dock[side="left"]');

test('handbook: source control, decorations, diff', async ({ page }) => {
  await makeWorkspaces(page);
  await openNote(page, 'Spring launch');
  await sourceControl(page);
  await shoot(page, 'panel-git', await around(page, 0, leftDock(page)));

  await panel(page, 'files');
  await panel(page, 'git', false);
  await leftDock(page).locator('.node.folder', { hasText: 'daily' }).click();
  await expect(leftDock(page).locator('.node.file', { hasText: 'Press list' })).toBeVisible();
  const tree = await around(page, 0, leftDock(page).locator('app-panel-frame', { has: page.locator('app-files-panel') }));
  await shoot(page, 'git-files-badges', tree);

  await sourceControl(page);
  await page.locator('.git-change', { hasText: 'Route plan' }).click();
  const diff = page.locator('app-diff-dialog .dialog');
  await expect(diff).toContainText('loading spot');
  // A small window makes a small dialog: the few lines are then not lost in it.
  await settle(page, SMALL);
  await shoot(page, 'dialog-diff', await around(page, 16, diff));
  await diff.locator('button', { hasText: 'Close' }).click();
});

test('handbook: history and save conflict', async ({ page }) => {
  await makeWorkspaces(page);
  await openNote(page, 'Hazel Bakery');
  const editor = page.locator('app-editor .cm-content').filter({ visible: true }).first();
  const addLine = async (text: string): Promise<void> => {
    await editor.locator('.cm-line', { hasText: 'Pickup at 12:30' }).click();
    await page.keyboard.press('End');
    await page.keyboard.type(text);
    await page.keyboard.press('Control+S');
    await page.waitForTimeout(900);
  };
  await addLine(' Ring at the side door.');
  await addLine(' Invoices go out monthly.');

  await page.locator('app-editor .more').filter({ visible: true }).first().click();
  await page.getByRole('menuitem', { name: 'History…', exact: true }).click();
  const history = page.locator('app-history-dialog .dialog');
  await expect(history).toBeVisible();
  await settle(page, SMALL);
  await shoot(page, 'dialog-history', await around(page, 16, history));
  await history.locator('button', { hasText: 'Close' }).click();
  await settle(page);

  // Another program changes the file while the tab holds a change of its own.
  fs.appendFileSync(path.join(NUTTY_DIR, 'Customers', 'Hazel Bakery.md'), '\nAdded on the phone: closed on Mondays.\n');
  await addLine(' Boxes come back empty the next day.');
  const conflict = page.locator('app-conflict-dialog .dialog');
  await expect(conflict).toBeVisible();
  await settle(page, { ...SMALL, height: 680 });
  await shoot(page, 'dialog-conflict', await around(page, 16, conflict));
  await page.keyboard.press('Escape');
});

test('handbook: draw.io in a note and in its tab', async ({ page }) => {
  await makeWorkspaces(page);
  await openNote(page, 'Spring launch');
  const editor = page.locator('app-editor').filter({ visible: true }).first();
  const content = editor.locator('.cm-content');
  await content.locator('.cm-line', { hasText: 'In spring we want' }).click();
  await editor.locator('.cm-scroller').evaluate((scroller) => (scroller.scrollTop = scroller.scrollHeight));
  const picture = content.locator('img:not(.cm-widgetBuffer)').first();
  await expect(picture).toBeVisible();
  const heading = content.locator('.cm-line', { hasText: 'How an order travels' });
  await shoot(page, 'editor-drawio-embed', await around(page, 8, heading, picture));

  await leftDock(page).locator('.node.folder', { hasText: 'img' }).click();
  await leftDock(page).locator('.node.file', { hasText: /delivery-flow\.drawio$/ }).click();
  await page.keyboard.press('Control+Alt+B');
  const frame = page.frameLocator('iframe.drawio-frame');
  await expect(frame.locator('.geDiagramContainer svg', { hasText: 'Rider collects' })).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(2_000);
  await shoot(page, 'tab-drawio');
});
