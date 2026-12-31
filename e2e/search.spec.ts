import { test, expect, type Page } from './fixtures/drey';
import { expectActiveNote } from './fixtures/active-note';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { tabSelector } from './fixtures/tabs';

/**
 * The Search panel: hits while typing, the scope as words, the switches Aa / ab / .*, the message for a broken pattern and
 * the end of an endless one, Replace in the open note and, after one confirmation, in the folder's files; then the Tags
 * settings, whose colours reach the pills at once. The notes are there before the start (`seedVault`): the index builds in
 * the background, and the assertions poll until the first round is through.
 */

const TAGGED = [
  '# Sailing log',
  '',
  '## Morning #sailing',
  '',
  'Went out early, flat water.',
  '',
  '## Evening',
  '',
  'Sunset watch, no #sailing needed.',
  '',
].join('\n');

const PLAIN = ['# Plain notes', '', '## Groceries', '', 'Buy flat peaches and bread.', ''].join('\n');

/** The pattern `(a+)+$` needs hours for this line. */
const LETTERS = `# Letters\n\n${'a'.repeat(60)}!\n`;

const MERGE = ['# Merge note', '', '## Link list', '', 'Ref #alpha and #beta here.', ''].join('\n');

test.use({
  seedVault: { 'sailing.md': TAGGED, 'plain.md': PLAIN, 'merge.md': MERGE, 'letters.md': LETTERS },
});

async function openSearchPanel(page: Page): Promise<void> {
  // The panel needs vertical room -- close the content-height
  // Calendar first so the opened panel's hit rows stay inside its scroll
  // clip at short windows (see tasks.spec openTasksPanel).
  await page.locator('app-dock-strip button[aria-label="Hide Calendar"]').click();
  // The chord needs Search started (it registers `search.open`) — wait for the widget's strip icon first.
  await expect(page.locator('app-dock-strip button[data-widget="find"]')).toBeVisible();
  await page.keyboard.press('Control+Shift+f');
  await expect(page.locator('app-panel-frame .find')).toBeVisible();
}

async function runSearch(page: Page, text: string): Promise<void> {
  const panel = page.locator('app-panel-frame', { has: page.locator('.find') });
  // One field for text and #tags (milestone 43): the shared tag field's input.
  const field = panel.locator('.find-field .tag-field-input').first();
  await field.fill(text);
  await field.press('Enter');
}

/** One of the switches or scope words above the hits, by its label. */
const control = (page: Page, label: string) => page.locator(`app-panel-frame .find button[aria-label="${label}"]`);

test.describe('Search panel', () => {
  // Search is a part of the base: all of this holds with the Tags plugin off.
  test.use({ appConfig: { plugins: { disabled: ['tickets', 'tags'] } } });

  test('text search finds untagged notes, grouped per file, and opens at the line', async ({
    page,
  }) => {
    await openSearchPanel(page);

    await runSearch(page, 'flat water');
    const panel = page.locator('app-panel-frame', { has: page.locator('.find') });

    // Terms AND within one section: only the sailing Morning section has
    // both "flat" and "water".
    await expect(panel.locator('.status')).toHaveText(/1 in 1 note/);

    // THE FIX under test: the untagged note is searchable at all — its only
    // section carries no inline #tag.
    await runSearch(page, 'peaches');
    await expect(panel.locator('.status')).toHaveText(/1 in 1 note/);
    await expect(panel.locator('.find-group')).toHaveCount(1);

    // Opening a hit lands in the file at the section's line.
    await panel.locator('.find-hit').first().click();
    await expect(page.locator('app-editor .cm-content')).toContainText('flat peaches');
  });

  test('finds while it is typed, without accents, and a click opens the line of the match', async ({ page }) => {
    await openSearchPanel(page);
    const panel = page.locator('app-panel-frame', { has: page.locator('.find') });
    await panel.locator('.find-field .tag-field-input').pressSequentially('péaches');
    await expect(panel.locator('.find-hit .find-mark')).toHaveText('peaches');
    await expect(panel.locator('.find-hit-loc')).toHaveText(':5');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(panel.locator('.find-hit')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('app-editor .cm-activeLine')).toContainText('flat peaches');

    // Another form of the word is found and marked; Replace leaves it out, for it was not typed.
    await runSearch(page, 'watches');
    await expect(panel.locator('.find-hit .find-mark')).toHaveText('watch');
    await control(page, 'Replace').click();
    await expect(panel.locator('.state-line')).toHaveText('No matches');
    await expect(panel.locator('.find-replace button', { hasText: 'Replace all' })).toBeDisabled();
  });

  test('an endless pattern is ended and Drey stays usable', async ({ page }) => {
    await openSearchPanel(page);
    const panel = page.locator('app-panel-frame', { has: page.locator('.find') });
    await control(page, 'Regular expression').click();
    await runSearch(page, '(a+)+$');
    await expect(panel.locator('.state-line')).toContainText('too long', { timeout: 15_000 });
    await runSearch(page, 'p.aches');
    await expect(panel.locator('.status')).toHaveText(/1 in 1 note/);
  });

  test('a broken pattern says why once Enter asks for it', async ({ page }) => {
    await openSearchPanel(page);
    const panel = page.locator('app-panel-frame', { has: page.locator('.find') });

    await control(page, 'Regular expression').click();
    await runSearch(page, 'flat(');

    await expect(panel.locator('.state-line')).toContainText('flat(');
  });

  test('whole word narrows the match', async ({ page }) => {
    await openSearchPanel(page);
    const panel = page.locator('app-panel-frame', { has: page.locator('.find') });

    // As a substring, "at" lives inside "flat"/"watch" — both files match.
    await runSearch(page, 'at');
    await expect(panel.locator('.status')).toHaveText(/3 in 2 notes/);

    // As a whole word, "at" occurs nowhere.
    await control(page, 'Whole word').click();
    await runSearch(page, 'at');
    await expect(panel.locator('.state-line')).toHaveText('No matches');
  });

  test('file scope replaces inside the open document as an unsaved buffer edit', async ({
    page,
    vaultDir,
  }) => {
    await openSearchPanel(page);
    const panel = page.locator('app-panel-frame', { has: page.locator('.find') });

    // Open the file the replace should touch.
    await page.locator('app-dock[side="left"] .node.file', { hasText: 'sailing.md' }).click();
    await expect(page.locator('app-editor .cm-content')).toContainText('flat water');

    await control(page, 'This note').click();
    await runSearch(page, 'flat');
    await expect(panel.locator('.status')).toHaveText(/1 in this note/);

    await control(page, 'Replace').click();
    await panel.locator('.find-replace input').fill('smooth');
    await panel.locator('.find-replace button', { hasText: 'Replace all' }).click();

    // The replace patches the live buffer (like any typed edit): the tab
    // turns dirty and nothing reaches disk until the user saves.
    await expect(page.locator('app-editor .cm-content')).toContainText('smooth water');
    await expect(page.locator(tabSelector(' .dirty')).first()).toBeVisible();
    await expect
      .poll(() => fs.readFileSync(path.join(vaultDir, 'sailing.md'), 'utf-8'))
      .toContain('flat water');
  });

  test('vault replace goes through the bundled confirmation and writes the file', async ({
    page,
    vaultDir,
  }) => {
    await openSearchPanel(page);
    const panel = page.locator('app-panel-frame', { has: page.locator('.find') });

    await runSearch(page, 'sunset');
    await expect(panel.locator('.status')).toHaveText(/1 in 1 note/);

    await control(page, 'Replace').click();
    await panel.locator('.find-replace input').fill('sunrise');
    await panel.locator('.find-replace button', { hasText: 'Replace all' }).click();

    // The bundled confirmation lists the affected file before anything lands.
    // (The host's modal box carries both classes — `plugin-modal` + the
    // page's own.)
    const modal = page.locator('.plugin-modal.tag-search-modal');
    await expect(modal).toBeVisible();
    await expect(modal.locator('.tag-search-modal-path')).toHaveText('sailing.md');

    await modal.locator('button', { hasText: 'Replace all' }).click();
    await expect(modal).toHaveCount(0);
    await expect
      .poll(() => fs.readFileSync(path.join(vaultDir, 'sailing.md'), 'utf-8'))
      .toContain('sunrise watch');
  });
});

test.describe('Tags settings (prefix colors)', () => {
  // The startup daily note opens a moment after launch and takes the front; Settings opened before it would land behind it.
  test.beforeEach(async ({ page }) => {
    await expect(page.locator(tabSelector(), { hasText: /^\s*\d{4}-\d{2}-\d{2}/ }).first()).toBeVisible({ timeout: 20_000 });
  });

  test('a configured prefix recolors tag chips without a restart', async ({ page }) => {
    // Settings via the status-bar entry.
    await page.keyboard.press('Control+,');
    await page.locator('app-settings .category', { hasText: 'Tags' }).click();

    // The plugin settings host's body IS the `.tags-settings` element (the
    // page adds its class to it), so select it directly.
    const pane = page.locator('app-settings .plugin-settings-body.tags-settings');
    await pane.locator('button', { hasText: 'Add prefix' }).click();
    await pane.locator('.tags-settings-prefix').first().fill('sailing');
    // Enter commits the prefix (normalize + persist), like blurring it.
    await pane.locator('.tags-settings-prefix').first().press('Enter');
    // req-471: the colour is the drawn picker; its hex field takes the value, Enter commits it.
    await pane.locator('.tags-settings-color').first().click();
    const hex = page.locator('.color-picker-hex');
    await hex.fill('#123456');
    await hex.press('Enter');
    await expect(hex).toHaveCount(0);

    await page.keyboard.press('Escape');
    await expect(page.locator('app-settings')).toHaveCount(0);

    // A tag pill for #sailing now renders with the configured hue (inline
    // `--tag-hue`, which the theme's color-mix consumes). Polled: the
    // recolor rides the search:changed push → vocabulary re-pull.
    await page.locator('app-dock[side="left"] .node.file', { hasText: 'sailing.md' }).click();
    await expectActiveNote(page, 'sailing.md');
    const pill = page.locator('app-editor .cm-tag-pill[data-tag="sailing"]').first();
    await expect(pill).toBeVisible();
    await expect(async () => {
      const style = await pill.getAttribute('style');
      expect(style).toContain('#123456');
    }).toPass({ timeout: 10_000 });
  });

  test('rename rewrites the tag across the vault (milestone 53)', async ({ page, vaultDir }) => {
    await page.keyboard.press('Control+,');
    await page.locator('app-settings .category', { hasText: 'Tags' }).click();
    const pane = page.locator('app-settings .plugin-settings-body.tags-settings');

    // The tag list lands when the index's boot sweep has finished.
    const row = pane.locator('.tags-settings-tag-row', { hasText: 'sailing' });
    await expect(row).toBeVisible({ timeout: 10_000 });
    await row.locator('button', { hasText: 'Rename…' }).click();

    const modal = page.locator('.plugin-modal.tags-rename-modal');
    await expect(modal).toBeVisible();
    await modal.locator('.tags-settings-rename-input').fill('segeln');
    await modal.locator('button', { hasText: 'Preview' }).click();

    const apply = modal.locator('button', { hasText: 'Rename' });
    await expect(apply).toBeVisible();
    await apply.click();
    await expect(modal).toHaveCount(0);

    // Both occurrences in the file on disk are rewritten.
    await expect
      .poll(() => fs.readFileSync(path.join(vaultDir, 'sailing.md'), 'utf-8'))
      .toContain('#segeln');
    const content = fs.readFileSync(path.join(vaultDir, 'sailing.md'), 'utf-8');
    expect(content).not.toContain('#sailing');
  });

  test('a merge drops the duplicate it would create (milestone 53)', async ({ page, vaultDir }) => {
    await page.keyboard.press('Control+,');
    await page.locator('app-settings .category', { hasText: 'Tags' }).click();
    const pane = page.locator('app-settings .plugin-settings-body.tags-settings');

    const row = pane.locator('.tags-settings-tag-row', { hasText: 'alpha' });
    await expect(row).toBeVisible({ timeout: 10_000 });
    await row.locator('button', { hasText: 'Rename…' }).click();

    const modal = page.locator('.plugin-modal.tags-rename-modal');
    await expect(modal).toBeVisible();
    await modal.locator('.tags-settings-rename-input').fill('beta');
    await modal.locator('button', { hasText: 'Preview' }).click();

    // The target exists — the modal switches to merge wording.
    await expect(modal.locator('.tag-search-modal-title')).toHaveText(/Merge #alpha into #beta/);
    await modal.locator('button', { hasText: 'Merge' }).click();
    await expect(modal).toHaveCount(0);

    // One #beta token stays (the newcomer position wins, prose untouched);
    // #alpha is gone.
    await expect
      .poll(() => fs.readFileSync(path.join(vaultDir, 'merge.md'), 'utf-8'))
      .toContain('Ref #beta and here.');
    const content = fs.readFileSync(path.join(vaultDir, 'merge.md'), 'utf-8');
    expect(content).not.toContain('#alpha');
    expect(content.match(/#beta/g)?.length).toBe(1);
  });
});
