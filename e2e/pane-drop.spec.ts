import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, expect, type Page, refreshFiles } from './fixtures/drey';
import { expectActiveNote } from './fixtures/active-note';
import { tabSelector, stripSelector } from './fixtures/tabs';

/**
 * A vault file dropped onto a pane but not into `.cm-content` (the tab
 * strip, meta bar, empty state, the padding around the text) opens as a tab
 * in that pane -- `PaneDropService`, an exception to the window drop
 * guard. A drop on `.cm-content` itself is still CodeMirror's 
 * (covered by `image-drag.spec.ts`).
 */

async function refresh(page: Page): Promise<void> {
  await refreshFiles(page);
}

/** Clicks `first`, then Ctrl+clicks `second` and presses Enter -- sequential
 * clicks would keep only `second` (`openFile` replaces the focused clean
 * tab, milestone 32); the multi-selection open keeps both tabs. */
async function openTwo(page: Page, first: string, second: string): Promise<void> {
  await page.locator('app-dock[side="left"] .node.file', { hasText: first }).click();
  await page
    .locator('app-dock[side="left"] .node.file', { hasText: second })
    .click({ modifiers: ['ControlOrMeta'] });
  await page.keyboard.press('Enter');
  await expect(page.locator(tabSelector(), { hasText: first })).toHaveCount(1);
  await expect(page.locator(tabSelector(), { hasText: second })).toHaveCount(1);
}

/** Fire a real `DataTransfer`-carrying dragover + drop on `selector`. */
async function dropVaultPath(page: Page, selector: string, relPath: string): Promise<void> {
  await page.evaluate(
    ({ selector, relPath }: { selector: string; relPath: string }) => {
      const target = document.querySelector(selector);
      if (!target) {
        throw new Error(`no element for ${selector}`);
      }
      const dt = new DataTransfer();
      dt.setData('application/x-drey-vault-path', relPath);
      for (const name of ['dragover', 'drop'] as const) {
        const event = new DragEvent(name, { bubbles: true, cancelable: true });
        Object.defineProperty(event, 'dataTransfer', { value: dt });
        target.dispatchEvent(event);
      }
    },
    { selector, relPath },
  );
}

test.describe('drop a file onto a pane to open it', () => {
  test('dropped on the tab strip, the file opens as the active tab', async ({ page, vaultDir }) => {
    fs.writeFileSync(path.join(vaultDir, 'a.md'), '# a\n\nbody a\n');
    fs.writeFileSync(path.join(vaultDir, 'dropped.md'), '# dropped\n\nhello from dropped\n');
    await refresh(page);
    await page.locator('app-dock[side="left"] .node.file', { hasText: 'a.md' }).click();
    await expectActiveNote(page, 'a.md');

    await expect(page.locator(tabSelector(), { hasText: 'dropped.md' })).toHaveCount(0);

    await dropVaultPath(page, stripSelector(), 'dropped.md');

    const droppedTab = page.locator(tabSelector(), { hasText: 'dropped.md' });
    await expect(droppedTab).toHaveCount(1);
    await expect(droppedTab).toHaveClass(/active/);
    await expect(page.locator('app-editor .cm-content')).toContainText('hello from dropped');
  });

  test('dropped on a column’s body, the file opens in that column', async ({ page, electronApp, vaultDir }) => {
    // The split editor is gone (req-766 to req-768): a second pane is a second column of the band, which
    // needs a window wide enough for two readable columns.
    await electronApp.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0];
      win?.unmaximize();
      win?.setSize(2300, 1240);
    });
    await page.waitForFunction(() => window.innerWidth >= 2260);
    fs.writeFileSync(path.join(vaultDir, 'a.md'), '# a\n\nbody a\n');
    fs.writeFileSync(path.join(vaultDir, 'b.md'), '# b\n\nbody b\n');
    fs.writeFileSync(path.join(vaultDir, 'side.md'), '# side\n\nside note\n');
    await refresh(page);
    await openTwo(page, 'a.md', 'b.md');
    await expect(page.locator('app-pane-pager .column')).toHaveCount(2);
    const columns = page.locator('app-pane-pager .column');
    const editorOf = (column: number, name: string) => columns.nth(column).locator(`app-editor[data-drey-doc$="::${name}"]`);
    await expect(editorOf(0, 'a.md')).toHaveCount(1);
    await expect(editorOf(1, 'b.md')).toHaveCount(1);

    // Drop side.md on the first column's leaf (its body, away from .cm-content).
    await dropVaultPath(page, 'app-pane-leaf', 'side.md');

    // The file opens in the column it was dropped on, where the clean document of that column was
    // (an open replaces the focused clean tab); the other column keeps its document.
    await expect(editorOf(0, 'side.md')).toHaveCount(1);
    await expect(editorOf(1, 'b.md')).toHaveCount(1);
    await expect(editorOf(1, 'side.md')).toHaveCount(0);
    await expect(page.locator(tabSelector(), { hasText: 'side.md' })).toHaveCount(1);
  });
});
