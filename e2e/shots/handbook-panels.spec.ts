/** Handbook: the panels of the docks, the replace question, and the notes folder on top of Files. */
import type { Page } from '@playwright/test';
import { around, expect, makeWorkspaces, openNote, panel, parkMouse, shoot, test, type Clip } from './stage';

const dock = (page: Page, side: 'left' | 'right') => page.locator(`app-dock[side="${side}"]`);

/** The dock from its icons down to the last of `height` pixels. */
async function dockPart(page: Page, side: 'left' | 'right', height: number): Promise<Clip> {
  return { ...(await around(page, 0, dock(page, side))), height };
}

const node = (page: Page, kind: 'folder' | 'file', name: string) => page.locator(`app-dock[side="left"] .node.${kind}`, { hasText: name }).first();

test('handbook: calendar, files, notes folder', async ({ page }) => {
  await makeWorkspaces(page);
  await page.locator('button[aria-label="Open today\'s daily note"]').click();
  await expect(page.locator('app-editor .cm-content', { hasText: 'the spring launch' })).toBeVisible();
  await page.locator('app-editor .cm-line', { hasText: 'Lunch walk' }).click();
  await node(page, 'folder', 'daily').click();
  await page.keyboard.press('Control+Alt+B');
  const text = page.locator('app-editor .cm-content').filter({ visible: true }).first();
  const calendar = await around(page, 0, dock(page, 'left'), text);
  await shoot(page, 'panel-calendar', { ...calendar, height: 640 });

  await node(page, 'folder', 'daily').click();
  await shoot(page, 'notes-folder', await around(page, 0, page.locator('app-rail'), dock(page, 'left')));
  await node(page, 'folder', 'daily').click();

  // Files: the folders of the project open.
  await node(page, 'folder', 'Customers').click();
  await openNote(page, 'Hazel Bakery');
  await parkMouse(page);
  await shoot(page, 'panel-files', await around(page, 0, dock(page, 'left')));

  await node(page, 'folder', 'Launch').click({ button: 'right' });
  const menu = page.locator('.ctx-menu, [role="menu"]').filter({ visible: true }).first();
  const part = await around(page, 8, dock(page, 'left'), menu);
  await shoot(page, 'panel-files-context-menu', { ...part, y: Math.max(0, part.y), height: part.height });
  await page.keyboard.press('Escape');
});

test('handbook: backlinks, outline, search, tasks, replace', async ({ page }) => {
  await makeWorkspaces(page);
  await openNote(page, 'Spring launch');
  await page.locator('app-editor .cm-line', { hasText: 'In spring we want' }).first().click();

  await panel(page, 'backlinks');
  await panel(page, 'find', false);
  await panel(page, 'outline', false);
  await expect(dock(page, 'right')).toContainText('Hazel Bakery');
  await parkMouse(page);
  await shoot(page, 'panel-backlinks', await dockPart(page, 'right', 520));

  await panel(page, 'outline');
  await panel(page, 'backlinks', false);
  await expect(dock(page, 'right')).toContainText('Route sheet');
  await parkMouse(page);
  await shoot(page, 'panel-outline', await dockPart(page, 'right', 400));

  await panel(page, 'find');
  await panel(page, 'outline', false);
  await page.locator('.find-tab', { hasText: 'Search' }).click();
  const field = page.locator('.find .find-field .tag-field-input').first();
  await field.fill('launch');
  await field.press('Enter');
  await expect(page.locator('.find .find-hit').first()).toBeVisible();
  await shoot(page, 'panel-search', await dockPart(page, 'right', 620));

  await field.fill('');
  await field.press('Enter');
  await page.locator('.find-tab', { hasText: 'Tasks' }).click();
  await expect(page.locator('.find-tasks .find-task').nth(3)).toBeVisible();
  await shoot(page, 'panel-tasks', await dockPart(page, 'right', 620));

  await page.locator('.find-tab', { hasText: 'Search' }).click();
  await field.fill('routes');
  await field.press('Enter');
  await expect(page.locator('.find .find-hit').first()).toBeVisible();
  await page.locator('.find .find-field [aria-label="Replace"]').first().click();
  await page.locator('.find .find-replace input').fill('rounds');
  await page.locator('.find .find-replace [aria-label="Replace all"]').click();
  const modal = page.locator('.plugin-modal.tag-search-modal');
  await shoot(page, 'dialog-confirm-replace', await around(page, 16, modal));
  await page.keyboard.press('Escape');
});
