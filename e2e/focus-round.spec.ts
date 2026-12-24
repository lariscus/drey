import * as path from 'node:path';
import { test, expect, type Page } from './fixtures/drey';
import { ENABLED, PINNED, SEED, firstPrompt, shellReady, showTerminal } from './fixtures/terminal-panel';

/**
 * `F6` / `Shift+F6` go round the open areas of the window: the left dock, the columns, the bottom dock, the right
 * dock. Also out of the terminal and a note; an open dialog keeps the keys.
 */

/** Where the keys are: the panel's id, or `column`. */
const where = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const active = document.activeElement;
    return active?.closest('app-panel-frame')?.getAttribute('data-panel-id') ?? (active?.closest('app-pane-leaf') ? 'column' : 'elsewhere');
  });

/** The open areas as they stand on screen, in the order of the round. */
const areas = (page: Page): Promise<string[]> =>
  page.evaluate(() => {
    const panels = (side: string): string[] =>
      [...document.querySelectorAll(`app-dock[side="${side}"] app-panel-frame:not(.closed)`)]
        .filter((frame) => frame.checkVisibility() && frame.querySelector(':scope > .body-wrap:not(.folded)') !== null)
        .map((frame) => frame.getAttribute('data-panel-id') ?? '');
    const columns = [...document.querySelectorAll('app-pane-pager app-pane-leaf')].map(() => 'column');
    return [...panels('left'), ...columns, ...panels('bottom'), ...panels('right')];
  });

test.describe('the F6 round', () => {
  test.skip(process.platform !== 'win32', 'the built-in profiles are Windows shells');
  test.use({ seedVault: SEED, userDataPlugins: PINNED, appConfig: ENABLED });

  test('goes through every open area and back, out of the terminal too, and stays in a dialog', async ({ page, vaultDir }) => {
    test.setTimeout(120_000);
    await showTerminal(page);
    // The terminal takes the keys when its shell has started: the round begins after that.
    await shellReady(page, await firstPrompt(page), path.join(vaultDir, 'ready.txt'));
    await page.locator('app-files-panel .node.file', { hasText: 'Weekly plan' }).click();
    const content = page.locator('app-pane-leaf .cm-content').first();
    await content.click();
    await page.keyboard.press('Control+End');
    const open = await areas(page);
    expect(open).toContain('files');
    expect(open).toContain('terminal');
    expect(open).toContain('column');

    // From the note once round, one area per press.
    const start = open.indexOf('column');
    const seen: string[] = [];
    for (let step = 1; step <= open.length; step++) {
      await page.keyboard.press('F6');
      const expected = open[(start + step) % open.length]!;
      await expect.poll(() => where(page)).toBe(expected);
      seen.push(expected);
      if (expected === 'files') {
        // On the selected row: the arrows move at once.
        const row = page.locator('app-files-panel .node:focus');
        await expect(row).toContainText('Weekly plan');
        await page.keyboard.press('ArrowUp');
        await expect(row).not.toContainText('Weekly plan');
        await page.keyboard.press('ArrowDown');
        await expect(row).toContainText('Weekly plan');
      }
      if (expected === 'terminal') {
        await expect(page.locator('[data-drey-terminal] textarea:focus')).toHaveCount(1);
      }
    }
    expect(seen).toHaveLength(open.length);
    // Back in the note, the caret where it stood.
    await expect(content).toBeFocused();
    await page.keyboard.type('Caret kept.');
    await expect(content).toContainText('while I write.Caret kept.');

    // Backwards from the note is the area before it, and the terminal lets Shift+F6 go.
    await page.keyboard.press('Shift+F6');
    await expect.poll(() => where(page)).toBe(open[(start + open.length - 1) % open.length]!);

    await page.keyboard.press('Control+Shift+P');
    const dialog = page.locator('app-palette input');
    await expect(dialog).toBeFocused();
    await page.keyboard.press('F6');
    await page.waitForTimeout(300);
    await expect(dialog).toBeFocused();
  });
});
