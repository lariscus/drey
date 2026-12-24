import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, expect, type ElectronApplication, type Page } from './fixtures/drey';
import { expectActiveNote } from './fixtures/active-note';

/**
 * req-475 (owner 2026-11-23): one zoom for the whole app. Ctrl + / Ctrl - /
 * Ctrl 0 zoom the window -- the chrome and the editor grow together, in
 * Chromium's steps -- the level is stored in the app config, and Ctrl+wheel
 * does nothing. Sizes are compared in device pixels (CSS px x
 * devicePixelRatio): a window zoom leaves CSS sizes alone and scales the
 * ratio.
 */
test.use({ seedVault: { 'note.md': '# Note\n\nSome body text.\n' } });

async function openNote(page: Page): Promise<void> {
  await page.locator('app-dock[side="left"] .node.file', { hasText: 'note.md' }).click();
  await expectActiveNote(page, 'note.md');
}

/** The on-screen height of the titlebar and of an editor line, in device pixels. */
async function screenHeights(page: Page): Promise<{ chrome: number; editor: number }> {
  return page.evaluate(() => {
    const dpr = window.devicePixelRatio;
    const height = (selector: string): number =>
      (document.querySelector(selector)?.getBoundingClientRect().height ?? 0) * dpr;
    return { chrome: height('app-titlebar'), editor: height('app-editor .cm-line') };
  });
}

function zoomFactor(app: ElectronApplication): Promise<number> {
  return app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.isVisible());
    return win?.webContents.getZoomFactor() ?? 0;
  });
}

test('Ctrl + zooms the chrome and the editor together, Ctrl 0 resets, the level is stored', async ({
  page,
  electronApp,
  userDataDir,
}) => {
  await openNote(page);
  await page.locator('app-editor .cm-content').click();
  const before = await screenHeights(page);
  expect(before.chrome).toBeGreaterThan(0);
  expect(before.editor).toBeGreaterThan(0);

  await page.keyboard.press('Control+=');
  await expect.poll(() => zoomFactor(electronApp)).toBeCloseTo(1.1, 2);
  await expect.poll(async () => (await screenHeights(page)).chrome / before.chrome).toBeCloseTo(1.1, 1);
  const after = await screenHeights(page);
  expect(after.editor / before.editor).toBeCloseTo(1.1, 1);

  // Stored in the app config, not in the vault.
  const configFile = path.join(userDataDir, 'app-config.json');
  await expect
    .poll(() => JSON.parse(fs.readFileSync(configFile, 'utf8')).appearance?.zoom)
    .toBe(1.1);

  // Ctrl - steps down through 100% to 90%; Ctrl 0 is 100% again.
  await page.keyboard.press('Control+-');
  await page.keyboard.press('Control+-');
  await expect.poll(() => zoomFactor(electronApp)).toBeCloseTo(0.9, 2);
  await page.keyboard.press('Control+0');
  await expect.poll(() => zoomFactor(electronApp)).toBeCloseTo(1, 2);
});

test('Ctrl+wheel zooms nothing', async ({ page, electronApp }) => {
  await openNote(page);
  const box = await page.locator('app-editor .cm-content').boundingBox();
  await page.mouse.move((box?.x ?? 0) + 20, (box?.y ?? 0) + 10);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -300);
  await page.keyboard.up('Control');
  // One Ctrl + afterwards lands on 110% only if the wheel left the zoom at 100%.
  await page.keyboard.press('Control+=');
  await expect.poll(() => zoomFactor(electronApp)).toBeCloseTo(1.1, 2);
  expect(await zoomFactor(electronApp)).toBeCloseTo(1.1, 2);
});

test.describe('a stored zoom', () => {
  test.use({ appConfig: { appearance: { zoom: 1.25 } } });

  test('is applied on start', async ({ page, electronApp }) => {
    await expect(page.locator('app-titlebar')).toBeVisible();
    await expect.poll(() => zoomFactor(electronApp)).toBeCloseTo(1.25, 2);
  });
});
