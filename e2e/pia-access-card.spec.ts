import fs from 'node:fs';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { test, expect, reloadApp } from './fixtures/drey';

/**
 * req-820 in the built app: the card *Assistant access* on a workspace's Settings page, in its second shape —
 * one sentence and two lists, *Released* and *Excluded*, a row per folder with *Remove*, and *Add folder…*
 * under each; no select. A right set through the app stands in its lists after a reload; a file whose
 * default is not *ask* gets the quiet row and its way back; *Remove* writes the right back into the file.
 * The folder picker of *Add folder…* is the OS's own dialog and is not played here (the page's spec plays it).
 *
 * With `DREY_BOARD_OUT=<folder>` the card is shot, Dark and Light. No model runs; the fixture is English.
 */
const OUT = process.env['DREY_BOARD_OUT'] ?? '';

/** A path as the card writes it: forward slashes, lower case. */
const plain = (folder: string): string => folder.replace(/\\/g, '/').toLowerCase();

/** The workspace file without the quotes the writer may put round a name. */
const definition = (file: string): string => fs.readFileSync(file, 'utf8').replace(/['"]/g, '');

/** Settings → Workspace → the page of the workspace *Drey*, with the card *Assistant access* on it. */
async function openCard(page: Page): Promise<void> {
  await reloadApp(page);
  await page.setViewportSize({ width: 1440, height: 1100 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await expect(page.locator('app-rail [data-workspace][aria-current="true"]')).toBeVisible({ timeout: 30_000 });
  // Right after a reload the window may not take the chord yet: press until Settings is there.
  await expect(async () => {
    await page.keyboard.press('Control+,');
    await expect(page.locator('app-settings')).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await page.locator('app-settings .category', { hasText: 'Workspace' }).first().click();
  await page.locator('app-settings button[data-workspace]', { hasText: 'Drey' }).first().click();
  await expect(page.locator('app-settings [data-settings-section="pia-access"]')).toBeVisible({ timeout: 30_000 });
}

test('req-820: the card has its second shape — two lists and no select; a right from the file stands in them, and the way back and Remove write the file', async ({ page, vaultDir }) => {
  test.setTimeout(240_000);

  // A workspace with a repository beside its main folder.
  const repo = path.join(path.dirname(vaultDir), 'drey-repo');
  fs.mkdirSync(path.join(repo, 'src', 'private'), { recursive: true });
  const made = await page.evaluate((r) => window.dreyApi.createWorkspace({ name: 'Drey', folders: [r], readOnlyFolders: [] }), repo);
  expect(made).toMatchObject({ ok: true });
  const id = (made as { id: string }).id;
  await page.evaluate((w) => window.dreyApi.switchWorkspace(w), id);
  const workspace = (await page.evaluate(() => window.dreyApi.getWorkspaces())).workspaces.find((w) => w.id === id);
  expect(workspace?.definitionFile).toBeTruthy();
  const file = workspace?.definitionFile ?? '';
  const mainFolder = workspace?.mainFolder ?? '';

  const card = page.locator('app-settings [data-settings-section="pia-access"]');
  // req-819 part 5 (milestone 736): the lists are `allow`, `local` and `deny` (were `released` and `excluded`); no `on-request` list since the one read point.
  const entry = (list: string): Locator => card.locator(`[data-pia-entry][data-pia-list="${list}"]`);
  /** The names of the rows on one list, in their order. */
  const listed = (list: string, expected: string[]): Promise<void> => expect(entry(list).locator('.sc-name')).toHaveText(expected);
  const shot = async (name: string): Promise<void> => {
    if (OUT === '') {
      return;
    }
    fs.mkdirSync(OUT, { recursive: true });
    for (const theme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
      await page.waitForTimeout(600);
      await card.screenshot({ path: path.join(OUT, `pia-access-card-${name}-${theme}.png`) });
    }
    await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  };
  // req-819 (milestone 736): the lists read Allow / Deny.
  const LEAD = 'Choose which folders the model may read and which it never reads.';
  const LEAD_REST = LEAD;

  // The second shape: one sentence and two lists, nothing set.
  await openCard(page);
  await expect(card.locator('[data-pia-lead]')).toHaveText(LEAD);
  // req-819 part 5 (milestone 736, 5df624d0f): a third list, Local only, between Allow and Deny.
  await expect(card.locator('.sc-name')).toHaveText(['Allow', '', 'Private', '', 'Deny', '']);
  await expect(card.locator('select')).toHaveCount(0);
  await expect(card.locator('[data-pia-entry]')).toHaveCount(0);
  await expect(card.locator('[data-action="default-reset"]')).toHaveCount(0);
  await shot('empty');

  // A right the page could have written: the main folder released, the repository excluded, a folder in it
  // released (the exception wins) - and the default not *ask*, with one folder stored as `ask`.
  await page.evaluate(async (w) => {
    await window.dreyApi.updateWorkspace(w, { piaChange: { op: 'default', state: 'none' } });
    await window.dreyApi.updateWorkspace(w, { piaChange: { op: 'set', list: 'sources', key: 'main', state: 'open' } });
    await window.dreyApi.updateWorkspace(w, { piaChange: { op: 'set', list: 'sources', key: 'drey-repo', state: 'none' } });
    await window.dreyApi.updateWorkspace(w, { piaChange: { op: 'set', list: 'folders', key: 'main/journal', state: 'ask' } });
    await window.dreyApi.updateWorkspace(w, { piaChange: { op: 'set', list: 'folders', key: 'drey-repo/src/private', state: 'open' } });
  }, id);
  await openCard(page);
  await expect(card.locator('[data-pia-lead]')).toHaveText(LEAD_REST);
  await expect(card.locator('[data-action="default-reset"]')).toHaveText('Reset');
  const restRow = card.locator('app-set-row', { has: page.locator('[data-action="default-reset"]') });
  await expect(restRow.locator('.sc-name')).toHaveText('All other folders');
  await expect(restRow.locator('.sc-desc')).toHaveText('Current access: Deny'); // req-819 part 5: *No access* reads *Deny*
  await listed('allow', ['Drey', 'src/private']);
  await listed('deny', ['drey-repo']);
  await expect(entry('allow').nth(1).locator('.sc-desc')).toHaveText('In drey-repo');
  // A rule stored `ask` stands on no list; the file keeps it.
  await expect(card.locator('[data-pia-entry="main/journal"]')).toHaveCount(0);
  // A source's second line says what it is and where it lies on this device.
  const mainLine = plain((await entry('allow').first().locator('.sc-desc').textContent()) ?? '');
  const repoLine = plain((await entry('deny').locator('.sc-desc').textContent()) ?? '');
  expect(mainLine.startsWith('main folder · ') && mainLine.endsWith(plain(mainFolder))).toBe(true);
  expect(repoLine.endsWith(plain(repo))).toBe(true);
  await shot('rest-none');

  // The way back: the page writes the right with the default *ask* — the file forgets the default, the third list goes.
  await card.locator('[data-action="default-reset"]').click();
  await expect(card.locator('[data-action="default-reset"]')).toHaveCount(0, { timeout: 30_000 });
  await expect
    .poll(() => definition(file), { timeout: 30_000 })
    .not.toContain('default: none');
  await expect(card.locator('[data-pia-lead]')).toHaveText(LEAD);
  await listed('allow', ['Drey', 'src/private']);
  await listed('deny', ['drey-repo']);
  await shot('lists');

  // *Remove* on the released folder inside the excluded repository: the page writes, and the file follows.
  await card.locator('[data-pia-entry="drey-repo/src/private"] [data-action="remove"]').click();
  await expect(entry('allow')).toHaveCount(1, { timeout: 30_000 });
  await expect
    .poll(() => definition(file), { timeout: 30_000 })
    .not.toContain('src/private');

  // *Remove* on the source itself: its rule goes from the file; the rest of the right stays.
  await card.locator('[data-pia-entry="drey-repo"] [data-action="remove"]').click();
  await expect(entry('deny')).toHaveCount(0, { timeout: 30_000 });
  await expect
    .poll(() => definition(file), { timeout: 30_000 })
    .not.toContain('drey-repo: none');
  await listed('allow', ['Drey']);
  await expect(card.locator('[data-pia-lead]')).toHaveText(LEAD);
  expect(definition(file)).toContain('main: open');
  expect(definition(file)).toContain('main/journal: ask');
});
