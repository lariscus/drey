import { test, expect, type Page, reloadApp } from './fixtures/drey';
import { expectActiveNote } from './fixtures/active-note';

/**
 * The Tasks panel: its scope and its filter, which are its own, the checkbox of a row that writes into the note, the kinds,
 * the orders, and what stays over a reload. The notes are there before the start (`seedVault`): the index of the folder is
 * built when the plugin starts, and a file added later from outside reaches it only with the next save.
 */

const NOTE = [
  '---',
  'title: Tasks demo',
  '---',
  '',
  '## Projekt Alpha #project',
  '',
  '- [ ] draft the brief',
  '- [x] send the invoice',
  '',
  '## Wohnen',
  '',
  'Fix the roof #task',
  '',
].join('\n');

const OTHER = ['---', 'title: Other', '---', '', '- [ ] water the plants', ''].join('\n');

test.use({ seedVault: { 'tasks-demo.md': NOTE, 'other.md': OTHER } });

async function openTasksPanel(page: Page): Promise<void> {
  await page.locator('app-dock[side="left"] .node.file', { hasText: 'tasks-demo.md' }).click();
  await expectActiveNote(page, 'tasks-demo.md');
  // The content-height Calendar would leave the opened panel's first rows
  // under its scroll clip at short windows -- close it first so the panel
  // gets room at any window height.
  await page.locator('app-dock-strip button[aria-label="Hide Calendar"]').click();
  await expect(page.locator('app-panel-frame .find-tasks')).toBeVisible();
  // Done tasks are hidden at first; these specs count them.
  await control(page, 'Show done').click();
}

const panelOf = (page: Page) => page.locator('app-panel-frame', { has: page.locator('.tasks-panel') });

/** One of the icons or scope words above the list, by its label. */
const control = (page: Page, label: string) => page.locator(`.tasks-panel button[aria-label="${label}"]`);

/** Picks a row of the panel's ⋯ menu. */
async function pickMenu(page: Page, label: string): Promise<void> {
  await panelOf(page).locator('.head').hover();
  await panelOf(page).locator('button[aria-label="More"]').click();
  await page.locator('.find-menu-item', { hasText: label }).click();
}

test.describe('Tasks panel', () => {
  test('note scope lists the live buffer and ticking a row rewrites the note', async ({ page }) => {
    await openTasksPanel(page);
    await control(page, 'This note').click();

    const panel = panelOf(page);
    const rows = panel.locator('.find-task');
    await expect(rows).toHaveCount(3);
    await expect(rows.locator('.find-task-title')).toHaveText(['draft the brief', 'send the invoice', 'Fix the roof']);
    await expect(panel.locator('.head .status')).toHaveText('2 open in this note');
    // The `#task` line carries its kind (kind choice default: both on).
    await expect(rows.filter({ hasText: 'Fix the roof' }).locator('.find-task-kind')).toHaveText('#task');

    // Tick the first row's checkbox: the open buffer gains the `x` and saves.
    // (Live Preview renders the box as a widget -- the done-task text gets
    // the `lp-task-done` decoration, same hook menu-and-dock.spec asserts.)
    await rows.filter({ hasText: 'draft the brief' }).locator('.find-task-box').click();
    await expect(
      page.locator('app-editor .cm-content .lp-task-done', { hasText: 'draft the brief' }),
    ).toHaveCount(1);
    await expect(panel.locator('.head .status')).toHaveText('1 open in this note');
    // The row follows the buffer (note scope scans the live editor).
    await expect(rows.filter({ hasText: 'draft the brief' })).toHaveClass(/done/);
  });

  test('vault scope: ticking rows back-to-back keeps every row done (regression)', async ({
    page,
  }) => {
    await openTasksPanel(page);

    const panel = panelOf(page);
    const rows = panel.locator('.find-task');
    await expect(rows).toHaveCount(4); // 3 in tasks-demo.md (1 done) + 1 in other.md

    // Tick the three open ones back-to-back, without waiting for the list
    // between clicks -- the old silent save drop lost every tick that
    // landed while the previous save was still running, and the next list
    // pull "reset" the rows to open.
    await rows.filter({ hasText: 'draft the brief' }).locator('.find-task-box').click();
    await rows.filter({ hasText: 'Fix the roof' }).locator('.find-task-box').click();
    await rows.filter({ hasText: 'water the plants' }).locator('.find-task-box').click();

    await expect(rows.filter({ hasText: 'draft the brief' })).toHaveClass(/done/);
    await expect(rows.filter({ hasText: 'Fix the roof' })).toHaveClass(/done/);
    await expect(rows.filter({ hasText: 'water the plants' })).toHaveClass(/done/);

    // And they reached DISK, not just the open buffers: after a reload the
    // rebuilt index still reports every row done.
    await reloadApp(page);
    const reloadedRows = panelOf(page).locator('.find-task');
    await expect(reloadedRows.filter({ hasText: 'draft the brief' })).toHaveClass(/done/);
    await expect(reloadedRows.filter({ hasText: 'Fix the roof' })).toHaveClass(/done/);
    await expect(reloadedRows.filter({ hasText: 'water the plants' })).toHaveClass(/done/);
    await expect(reloadedRows).toHaveCount(4); // the pre-done one still lists too
  });

  test('clicking the checkbox in the editor reaches the vault list and disk', async ({ page }) => {
    await openTasksPanel(page);

    const rows = panelOf(page).locator('.find-task');
    await expect(rows.filter({ hasText: 'draft the brief' })).toHaveCount(1);

    // Click the rendered checkbox in Live Preview -- no Ctrl+S anywhere.
    // (This used to only dirty the buffer: the vault list, a disk index,
    // never adopted it until an unrelated save.) The click gesture can be
    // swallowed by an in-flight decoration rebuild right after the tab opens
    // -- retry click and effect as ONE unit; the first effective click wins.
    await expect(async () => {
      await page
        .locator('app-editor .cm-content .cm-line', { hasText: 'draft the brief' })
        .locator('.lp-task')
        .click();
      await expect(
        page.locator('app-editor .cm-content .lp-task-done', { hasText: 'draft the brief' }),
      ).toHaveCount(1);
    }).toPass({ timeout: 20_000 });

    await expect(rows.filter({ hasText: 'draft the brief' })).toHaveClass(/done/);

    // The click saved the note: after a reload the index still says done.
    await reloadApp(page);
    await expect(
      panelOf(page).locator('.find-task', { hasText: 'draft the brief' }),
    ).toHaveClass(/done/);
  });

  test('the kind choice and the free-text field narrow the note list', async ({ page }) => {
    await openTasksPanel(page);
    await control(page, 'This note').click();

    const panel = panelOf(page);
    const rows = panel.locator('.find-task');
    await expect(rows).toHaveCount(3);

    // `#task lines` off: only the checkboxes remain.
    await pickMenu(page, '#task lines');
    await expect(rows).toHaveCount(2);

    // Free text narrows further, and Clear appears.
    await panel.locator('.find-field .tag-field-input').first().fill('invoice');
    await expect(rows).toHaveCount(1);
    await expect(rows.filter({ hasText: 'send the invoice' })).toHaveCount(1);
    await panel.locator('.find-field [aria-label="Clear"]').click();
    await expect(rows).toHaveCount(2);
  });

  test('groups by due date or by note, and the scope and the order stay over a reload', async ({ page }) => {
    await openTasksPanel(page);
    const panel = panelOf(page);
    const heads = panel.locator('.find-group-name');
    await expect(heads).toHaveText(['No date']);

    await control(page, 'Order').click();
    await page.locator('.find-menu-item', { hasText: 'File order' }).click();
    await expect(heads).toHaveText(['other.md', 'tasks-demo.md']);

    await control(page, 'Whole workspace').click();
    await reloadApp(page);
    await expect(control(page, 'Whole workspace')).toHaveAttribute('aria-checked', 'true');
    await expect(heads).toHaveText(['other.md', 'tasks-demo.md']);
  });

  test('a search leaves the list of tasks alone', async ({ page }) => {
    await openTasksPanel(page);
    const rows = panelOf(page).locator('.find-task');
    await expect(rows).toHaveCount(4);
    const search = page.locator('app-panel-frame .find');
    await search.locator('.tag-field-input').first().fill('plants');
    await expect(search.locator('.find-hit')).toHaveCount(1);
    await expect(rows).toHaveCount(4);
  });
});
