import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, expect, type Locator, type Page, refreshFiles } from './fixtures/drey';
import { tabSelector, stripSelector } from './fixtures/tabs';

/**
 * Real drag-and-drop for editor tabs: the source stays put
 * during the drag, a `.tab-drag-ghost` chip + a `.drop-line` show what
 * would happen, an invalid target shows `no-drop`, and the move commits
 * once on release.
 *
 * The seeded vault opens today's daily note on startup, so these tests
 * only ever assert on the `a.md` / `b.md` tabs they create, never the full
 * tab list.
 */

async function open(page: Page, vaultDir: string, name: string): Promise<void> {
  fs.writeFileSync(path.join(vaultDir, name), `# ${name}\n\nbody of ${name}\n`);
  await refreshFiles(page);
  await page.locator('app-dock[side="left"] .node.file', { hasText: name }).click();
}

/**
 * Opens two files side by side in one strip. Sequential clicks keep only
 * the last file any more -- `openFile` replaces the focused clean tab
 * (milestone 32) -- so both rows are selected (Ctrl+click) and opened in
 * one Enter: `openSelection` replaces only on its first call, so both tabs
 * survive.
 */
async function openTwo(page: Page, vaultDir: string, first: string, second: string): Promise<void> {
  await open(page, vaultDir, first); // replaces the startup daily tab
  fs.writeFileSync(path.join(vaultDir, second), `# ${second}\n\nbody of ${second}\n`);
  await refreshFiles(page);
  await page
    .locator('app-dock[side="left"] .node.file', { hasText: second })
    .click({ modifiers: ['ControlOrMeta'] });
  await page.keyboard.press('Enter');
  await expect(tab(page, first)).toHaveCount(1);
  await expect(tab(page, second)).toHaveCount(1);
}

async function centre(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (!box) {
    throw new Error('locator has no bounding box');
  }
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/**
 * Order of the a.md / b.md tabs across every pane (daily note filtered out). The band (req-766, milestone 671) keeps
 * its order in `data-band-index` -- the open document's tab stays in the strip (`.away`) under its card, which is
 * drawn after the strip -- so the band is read by index, a docked pane's strip in DOM order.
 */
async function abOrder(page: Page): Promise<string[]> {
  const band = await page.locator('app-band-bar .tab[data-band-index]').evaluateAll((tabs) =>
    tabs
      .map((tab) => ({ at: Number((tab as HTMLElement).dataset['bandIndex']), name: tab.querySelector('.name')?.textContent ?? '' }))
      .sort((a, b) => a.at - b.at)
      .map((tab) => tab.name),
  );
  const docked = await page.locator('app-tab-bar .tab .name').allInnerTexts();
  return [...band, ...docked].map((n) => n.trim()).filter((n) => n === 'a.md' || n === 'b.md');
}

const tab = (page: Page, name: string): Locator =>
  page.locator(tabSelector(), { hasText: name });

test.describe('tab drag-and-drop', () => {
  test('the pin glyph of a pinned tab unpins it on a click (req-496)', async ({ page, vaultDir }) => {
    await openTwo(page, vaultDir, 'a.md', 'b.md');
    await tab(page, 'a.md').click({ button: 'right' });
    await page.getByRole('menuitem', { name: /^Pin tab$/ }).click(); // the tab menu's rows are menuitems since req-766 (milestone 671)
    const pin = tab(page, 'a.md').locator('button.pin');
    await expect(pin).toHaveAttribute('aria-label', 'Unpin tab');
    // The other tab is the active one; a click on a's pin must not activate a.
    await tab(page, 'b.md').click();
    await pin.hover();
    await page.screenshot({ path: path.join('test-results', 'fidelity', 'ui-redesign-req496-pin.png'), clip: (await tab(page, 'a.md').boundingBox()) ?? undefined });
    await pin.click();
    await expect(tab(page, 'a.md').locator('.pin')).toHaveCount(0);
    await expect(tab(page, 'a.md')).toHaveAttribute('aria-selected', 'false');
    // The band's open card (req-766, milestone 671) is no `role=tab` with aria-selected; it is the active one.
    await expect(tab(page, 'b.md')).toHaveClass(/\bactive\b/);
  });

  test('reorder within a pane commits only on drop', async ({ page, vaultDir }) => {
    await openTwo(page, vaultDir, 'a.md', 'b.md');
    expect(await abOrder(page)).toEqual(['a.md', 'b.md']);

    const from = await centre(tab(page, 'a.md'));
    const to = await centre(tab(page, 'b.md'));

    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x + 20, to.y, { steps: 10 });

    // Mid-drag: source dimmed but not moved, ghost + drop-line visible.
    await expect(page.locator(tabSelector('.dragging'))).toHaveCount(1);
    await expect(page.locator('body > .tab-drag-ghost')).toContainText('a.md');
    await expect(page.locator(stripSelector(' .drop-line'))).toHaveCount(1);
    await expect(page.locator('body > .drag-overlay')).toHaveCount(1);
    expect(await abOrder(page)).toEqual(['a.md', 'b.md']); // deferred

    await page.mouse.up();

    // The commit happens on release; under a loaded machine the render can
    // lag the mouse-up, so poll instead of reading the DOM exactly once.
    await expect
      .poll(() => abOrder(page))
      .toEqual(['b.md', 'a.md']); // committed
    await expect(page.locator('body > .drag-overlay')).toHaveCount(0);
    await expect(page.locator(stripSelector(' .drop-line'))).toHaveCount(0);
  });

  test('dropping on a non-pane area is a no-op (no-drop)', async ({ page, vaultDir }) => {
    await openTwo(page, vaultDir, 'a.md', 'b.md');

    const from = await centre(tab(page, 'a.md'));
    const dock = await centre(page.locator('app-dock[side="left"]'));

    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(dock.x, dock.y, { steps: 10 });

    expect(await page.evaluate(() => getComputedStyle(document.body).cursor)).toBe('no-drop');
    await expect(page.locator(stripSelector(' .drop-line'))).toHaveCount(0);

    await page.mouse.up();
    expect(await abOrder(page)).toEqual(['a.md', 'b.md']); // unchanged
  });

  test('a band tab dropped on a column’s body means nothing: no pane takes it, the band keeps its order (req-766)', async ({ page, electronApp, vaultDir }) => {
    // The split editor is gone, so there is no pane to move a tab into: the columns are slots of the one band, and
    // a tab is moved on the bar only. Two columns need a window wide enough for two readable columns.
    await electronApp.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      win?.unmaximize();
      win?.setSize(2300, 1240);
    });
    await page.waitForFunction(() => window.innerWidth >= 2260);
    await openTwo(page, vaultDir, 'a.md', 'b.md');
    await expect(page.locator('app-pane-pager .column')).toHaveCount(2);
    expect(await abOrder(page)).toEqual(['a.md', 'b.md']);

    // Drag a.md onto the body of the second column.
    const from = await centre(tab(page, 'a.md'));
    const columnTwoBody = await centre(page.locator('app-editor .cm-content').nth(1));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(columnTwoBody.x, columnTwoBody.y, { steps: 12 });
    await expect(page.locator('app-pane-leaf.drop-target')).toHaveCount(0);
    await page.mouse.up();

    await expect(page.locator('body > .drag-overlay')).toHaveCount(0);
    expect(await abOrder(page)).toEqual(['a.md', 'b.md']); // unchanged
    await expect(page.locator('app-pane-pager .column')).toHaveCount(2);
    await expect(tab(page, 'a.md')).toHaveCount(1);
    await expect(tab(page, 'b.md')).toHaveCount(1);
  });
});
