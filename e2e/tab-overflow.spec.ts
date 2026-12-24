import * as fs from 'node:fs';
import * as path from 'node:path';
import { test, expect, refreshFiles, type Page } from './fixtures/drey';
import { tabSelector } from './fixtures/tabs';

/**
 * req-497 (board Tab overflow) as the band bar draws it since req-766: with more tabs than fit, none goes under
 * 96 px, `‹ ›` stay put (dead at the ends of the band) and pull the band one document, the wheel over the bar
 * scrolls the tabs and nothing else, and the open card -- the active document's tab -- is always in the bar.
 */

const NAMES = Array.from({ length: 14 }, (_, i) => `meeting-notes-${String(i + 1).padStart(2, '0')}.md`);

/** In a window this narrow the left dock folds by itself (req-742); the title bar's toggle opens it over the rule. */
async function openFilesDock(page: Page): Promise<void> {
  const toggle = page.locator('app-titlebar .dock-toggle[data-dock-toggle="left"]');
  await expect(toggle).toBeVisible();
  // The window's narrowing folds the dock a moment after the resize: open it only once it has folded, or the
  // fold takes the dock back right after the toggle opened it.
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('app-dock[side="left"] app-files-panel')).toBeVisible();
}

async function openAll(page: Page, vaultDir: string): Promise<void> {
  for (const name of NAMES) {
    fs.writeFileSync(path.join(vaultDir, name), `# ${name}\n\nbody\n`);
  }
  await openFilesDock(page);
  await refreshFiles(page);
  // The start's daily note holds a tab: closed, so that the first file opened is the first of the band.
  await expect(page.locator(tabSelector())).toHaveCount(1);
  await page.locator(tabSelector(' .close')).first().click();
  await expect(page.locator(tabSelector())).toHaveCount(0);
  const rows = page.locator('app-dock[side="left"] .node.file');
  // One plain click each: a document opens as the neighbour after the one before it and takes the open card (req-766).
  for (const [i, name] of NAMES.entries()) {
    await rows.filter({ hasText: name }).click();
    await expect(page.locator(tabSelector(), { hasText: name })).toHaveCount(1);
    await expect(page.locator(tabSelector())).toHaveCount(i + 1);
  }
}

// Each note is to open beside the others, not take the place of the clean one before it.
test.use({ appConfig: { editor: { openDocuments: 'new-tab' } } });

test('many tabs in a narrow window: a minimum width, ‹ › and the active tab in view (req-497, req-766)', async ({ page, electronApp, vaultDir }) => {
  await electronApp.evaluate(({ BrowserWindow }) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.webContents.getURL().startsWith('app://')) {
        win.setContentSize(900, 700);
      }
    }
  });
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(900);
  await openAll(page, vaultDir);

  const bar = page.locator('app-band-bar');
  const tabs = bar.locator('.strip .tab');
  const previous = bar.locator('button.turn.previous');
  const next = bar.locator('button.turn:not(.previous)');
  const track = bar.locator('.track');
  const openCard = bar.locator('.tab.over.active');

  // Not one tab is narrower than 96 px, so none is an empty slot; every document has its tab.
  await expect(tabs).toHaveCount(NAMES.length);
  const widths = await tabs.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
  expect(Math.min(...widths)).toBeGreaterThanOrEqual(96);

  // The last document opened is the active one: the band stops there, `›` is dead and `‹` pulls one document.
  const last = NAMES[NAMES.length - 1];
  await expect(openCard).toHaveAttribute('title', last);
  await expect(previous).toBeEnabled();
  await expect(next).toBeDisabled();
  // The band's own order: the document before the open one is the one `‹` pulls in.
  const order = await tabs.evaluateAll((els) => els.map((e) => e.getAttribute('title')));
  expect(order[order.length - 1]).toBe(last);
  await previous.click();
  await expect(openCard).toHaveAttribute('title', order[order.length - 2] ?? '');
  await expect(next).toBeEnabled();

  // The wheel over the bar scrolls the tabs only: the strip moves, the open card stays the same document.
  const stripLeft = (): Promise<number> => bar.locator('.strip').evaluate((el) => Math.round(el.getBoundingClientRect().left));
  const before = await stripLeft();
  // The open card lies over the middle of the track: the pointer goes there anyway, the wheel bubbles to the track.
  await track.hover({ force: true });
  await page.mouse.wheel(0, -200);
  await expect.poll(stripLeft).not.toBe(before);
  await expect(openCard).toHaveAttribute('title', order[order.length - 2] ?? '');

  // A tab that becomes active is in the bar, whichever end of the band it sat at: open the first file again
  // (its tab, far left), and the last one after it.
  const inBar = (): Promise<boolean> =>
    openCard.evaluate((el, selector) => {
      const row = document.querySelector(selector)!.getBoundingClientRect();
      const box = el.getBoundingClientRect();
      return box.left >= row.left - 1 && box.right <= row.right + 1;
    }, 'app-band-bar');
  const rows = page.locator('app-dock[side="left"] .node.file');
  await rows.filter({ hasText: NAMES[0] }).click();
  await expect(openCard).toHaveAttribute('title', NAMES[0]);
  await expect.poll(inBar).toBe(true);
  await expect(previous).toBeDisabled();
  await rows.filter({ hasText: NAMES[NAMES.length - 1] }).click();
  await expect(openCard).toHaveAttribute('title', last);
  await expect.poll(inBar).toBe(true);
  await expect(next).toBeDisabled();

  fs.mkdirSync(path.join('test-results', 'fidelity'), { recursive: true });
  await bar.screenshot({ path: path.join('test-results', 'fidelity', 'ui-redesign-req497-tabs.png') });
});
