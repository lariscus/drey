/** Handbook: the window, the menus above a note, the palettes, two columns and two areas. */
import type { Page } from '@playwright/test';
import { openMenu } from '../fixtures/menu';
import { setEditorMode } from '../fixtures/editor-mode';
import { around, expect, makeWorkspaces, openNote, settle, shoot, test } from './stage';

/** Folds a folder of the Files tree that stands open. */
async function fold(page: Page, name: string): Promise<void> {
  await page.locator('app-dock[side="left"] .node.folder', { hasText: name }).first().click();
}

/** Opens a note as a tab of its own: an Enter alone replaces an unchanged one. */
async function openBeside(page: Page, name: string): Promise<void> {
  await page.keyboard.press('Control+P');
  await page.keyboard.type(name);
  await expect(page.locator('app-palette .item').first()).toContainText(name);
  await page.keyboard.press('Control+Enter');
  await expect(page.locator('app-band-bar .tab', { hasText: name }).last()).toBeVisible();
}

test('handbook: window, menus, editor, palettes, columns', async ({ page }) => {
  await makeWorkspaces(page);
  await openNote(page, 'Spring launch');
  await fold(page, 'daily');
  const editor = page.locator('app-editor').filter({ visible: true }).first();
  // Search with hits in it, so that the right dock shows what it is for.
  const search = page.locator('.find .find-field .tag-field-input').first();
  await search.fill('launch');
  await search.press('Enter');
  await expect(page.locator('.find .find-hit').first()).toBeVisible();
  await editor.locator('.cm-line', { hasText: 'In spring we want' }).click();
  await shoot(page, 'window-overview');
  await search.fill('');
  await search.press('Enter');

  await openMenu(page, 'View');
  const sub = page.locator('app-menu-button .mb-sub');
  await expect(sub).toBeVisible();
  await shoot(page, 'titlebar-view-menu', await around(page, 8, page.locator('app-menu-button .mb-btn'), page.locator('app-menu-button .mb-list'), sub));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(sub).toHaveCount(0);

  const bar = editor.locator('.chrome').first();
  await editor.locator('.mode-switch').click();
  const modes = page.locator('.mode-menu');
  await shoot(page, 'editor-mode-menu', await around(page, 8, bar, modes, editor.locator('.cm-line', { hasText: 'In spring we want' })));
  await page.locator('app-editor .ctx-backdrop').click({ force: true });
  await expect(modes).toHaveCount(0);

  await editor.locator('.more').click();
  const more = page.locator('.more-menu');
  await shoot(page, 'editor-more-menu', await around(page, 8, bar, more));
  await page.locator('app-markdown-toolbar .backdrop').click({ force: true });
  await expect(more).toHaveCount(0);

  await setEditorMode(editor, 'source');
  const content = editor.locator('.cm-content');
  await shoot(page, 'editor-source', { ...(await around(page, 8, bar, content)), height: 560 });
  await setEditorMode(editor, 'live');

  await page.keyboard.press('Control+P');
  const palette = page.locator('app-palette .palette');
  await expect(palette).toBeVisible();
  await page.keyboard.type('plan');
  await expect(palette.locator('.item').first()).toContainText('plan', { ignoreCase: true });
  await shoot(page, 'palette-files', await around(page, 24, palette));
  await page.keyboard.press('Escape');

  await page.keyboard.press('Control+Shift+P');
  await expect(palette).toBeVisible();
  await shoot(page, 'palette-commands', await around(page, 24, palette));
  await page.keyboard.press('Escape');

  // Two columns need a wide document area: both docks out of the way and a wider window.
  await page.keyboard.press('Control+Alt+B');
  await page.keyboard.press('Control+B');
  await settle(page, { width: 1650, height: 860 });
  await openBeside(page, 'Route plan');
  await expect(page.locator('app-editor .cm-content', { hasText: 'each under an hour' })).toBeVisible();
  await page.locator('app-editor .cm-line', { hasText: 'each under an hour' }).click();
  await expect(page.locator('app-editor').filter({ visible: true })).toHaveCount(2);
  await shoot(page, 'panes-split');
  await settle(page);

  // The slash menu on an empty line of a new note.
  await page.keyboard.press('Control+N');
  const fresh = page.locator('app-editor .cm-content').filter({ visible: true }).last();
  await fresh.click();
  await page.keyboard.type('/');
  const slash = page.locator('.cm-tooltip-autocomplete');
  await expect(slash.getByRole('option').first()).toBeVisible();
  await page.waitForTimeout(700); // the menu finds its place beside the caret
  const column = await around(page, 12, slash, page.locator('.cm-completionInfo').first(), fresh.locator('.cm-line').first());
  await shoot(page, 'slash-menu', column);

  // Two areas, each with a tab row of its own.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Backspace');
  await page.locator('app-band-bar .tab', { hasText: 'untitled' }).locator('.close').last().click();
  await settle(page, { width: 1650, height: 860 });
  await openBeside(page, 'Opening day');
  await page.locator('app-band-bar .tab', { hasText: 'Route plan' }).last().click();
  await page.keyboard.press('Alt+Shift+Equal');
  await expect(page.locator('app-pane-pager')).toHaveCount(2);
  const [left, right] = [page.locator('app-pane-pager').first(), page.locator('app-pane-pager').nth(1)];
  await left.locator('.tab', { hasText: 'Spring launch' }).last().click();
  await openBeside(page, 'Flyer text');
  await right.locator('.tab', { hasText: 'Route plan' }).last().click();
  await right.locator('.cm-line', { hasText: 'each under an hour' }).click();
  await shoot(page, 'areas');
});
