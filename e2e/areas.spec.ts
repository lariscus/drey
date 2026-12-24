import * as path from 'node:path';
import { _electron, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { test, expect, waitForStartupReady } from './fixtures/drey';

/**
 * Areas of the document area (ADR-0156): *Divide right* gives the document with the caret a tab row of its own, the line
 * between two areas moves, a killed program starts with the same areas and the text that was not saved, a narrow window
 * shows them joined and gives them back where he read, and an area goes with its last tab.
 */
const LONG = Array.from({ length: 80 }, (_, n) => `Paragraph ${n + 1}. ${'The tide table says when the harbour can be entered. '.repeat(5)}`).join('\n\n');
const NOTES = ['Harbour.md', 'Release.md', 'Sync.md'];

test.use({
  seedVault: Object.fromEntries(NOTES.map((name) => [name, `# ${name}\n\n${LONG}\n`])),
  appConfig: { spellcheck: { enabled: false }, editor: { openDocuments: 'new-tab' } },
  launchArgs: ['--force-device-scale-factor=1'],
});

async function resize(app: ElectronApplication, page: Page, width: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0]?.setSize(w, 1000), width);
  await page.waitForFunction((w) => Math.abs(window.innerWidth - w) <= 40, width);
}

const areas = (page: Page): Locator => page.locator('app-pane-pager');
/** The tabs of each area, left to right. */
const tabs = (page: Page): Promise<string[][]> =>
  areas(page).evaluateAll((all) => all.map((area) => [...area.querySelectorAll('.strip .tab .name')].map((name) => name.textContent ?? '')));
const widths = (page: Page): Promise<number[]> => areas(page).evaluateAll((all) => all.map((area) => Math.round(area.getBoundingClientRect().width)));
const text = (page: Page, area: number): Locator => areas(page).nth(area).locator('.cm-content');
/** The first paragraph shown in an area. */
const topLine = (page: Page, area: number): Promise<string> =>
  areas(page).nth(area).locator('.cm-scroller').evaluate((scroller) => {
    const from = scroller.getBoundingClientRect().top;
    return [...scroller.querySelectorAll('.cm-line')].find((el) => el.getBoundingClientRect().bottom > from + 2 && el.textContent !== '')?.textContent?.slice(0, 14) ?? '';
  });

test('two areas: divided, dragged, killed, joined in a narrow window and closed', async ({ electronApp, page, userDataDir }) => {
  test.setTimeout(180_000);
  await page.locator('app-band-bar .tab.over.active .close').click();
  for (const name of NOTES) {
    await page.locator('app-dock[side="left"] .node.file', { hasText: name }).click();
  }
  await resize(electronApp, page, 2000);
  await expect.poll(() => tabs(page)).toEqual([NOTES]);

  // Dividing: the document keeps its place in the text and the caret, and so does the one left behind.
  await text(page, 0).locator('.cm-line').first().click();
  await areas(page).first().locator('.cm-scroller').evaluate((el) => (el.scrollTop = 2000));
  await page.waitForTimeout(400);
  const before = await topLine(page, 0);
  await page.keyboard.press('Alt+Shift++');
  await expect.poll(() => tabs(page)).toEqual([['Harbour.md', 'Release.md'], ['Sync.md']]);
  await expect(text(page, 1)).toBeFocused();
  await expect.poll(() => topLine(page, 1)).toBe(before);
  await areas(page).nth(1).locator('.cm-scroller').evaluate((el) => (el.scrollTop = 0));
  await text(page, 1).locator('.cm-line').first().click();
  await page.keyboard.type('not saved ');

  // A file opens in the area used last; one that is open is shown where it stands.
  await page.locator('app-dock[side="left"] .node.file', { hasText: 'Harbour.md' }).click();
  await expect(text(page, 0)).toContainText('Harbour.md');
  expect(await tabs(page)).toEqual([['Harbour.md', 'Release.md'], ['Sync.md']]);

  const box = (await page.locator('app-area-row > app-seam .seam').boundingBox())!;
  const [left] = await widths(page);
  await page.mouse.move(box.x, 500);
  await page.mouse.down();
  await page.mouse.move(box.x + 5000, 500, { steps: 3 });
  await expect.poll(async () => (await widths(page))[1]).toBe(420);
  await page.mouse.move(box.x - 60, 500, { steps: 3 });
  await page.mouse.up();
  const dragged = await widths(page);
  expect(dragged[0]).toBe(left - 60);
  const open = await tabs(page);

  await page.waitForTimeout(3_500); // the session writes its places and the unsaved text at the latest after 3 s
  const env = await electronApp.evaluate(({ session }) => {
    session.defaultSession.flushStorageData();
    return { ...process.env } as Record<string, string>;
  });
  const pid = await electronApp.evaluate(() => process.pid);
  const gone = electronApp.waitForEvent('close');
  process.kill(pid, 'SIGKILL'); // a quit would ask about the unsaved text
  await gone;

  const app = await _electron.launch({ args: [path.resolve(__dirname, '..'), `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1'], env });
  try {
    const isMain = (candidate: Page): boolean => candidate.url().startsWith('app://');
    const again = app.windows().find(isMain) ?? (await app.waitForEvent('window', { predicate: isMain, timeout: 60_000 }));
    await waitForStartupReady(again, app);
    await resize(app, again, 2000);
    await expect.poll(() => widths(again)).toEqual(dragged);
    expect(await tabs(again)).toEqual(open);
    await expect(text(again, 1)).toContainText('not saved');

    // Too narrow for two: one row on the screen, a mark where the second area begins, the caret where it was.
    await text(again, 1).locator('.cm-line').first().click();
    await areas(again).nth(1).locator('.cm-scroller').evaluate((el) => (el.scrollTop = 2000));
    await again.waitForTimeout(400);
    const place = await topLine(again, 1);
    await resize(app, again, 850);
    await expect.poll(() => tabs(again)).toEqual([NOTES]);
    await expect(again.locator('app-band-bar .strip .tab:has(.joined) .name')).toHaveText('Sync.md');
    await expect(text(again, 0)).toBeFocused();
    await expect.poll(() => topLine(again, 0)).toBe(place);
    await resize(app, again, 2000);
    await expect.poll(() => widths(again)).toEqual(dragged);
    expect(await tabs(again)).toEqual(open);
    await expect(text(again, 1)).toBeFocused();
    await expect.poll(() => topLine(again, 1)).toBe(place);
    await again.keyboard.type('apart again ');
    await expect(text(again, 1)).toContainText('apart again');

    await again.keyboard.press('Control+s');
    await expect(again.locator('app-band-bar .is-dirty')).toHaveCount(0);
    await areas(again).nth(1).locator('.tab.over .close').click();
    await expect.poll(() => tabs(again)).toEqual([['Harbour.md', 'Release.md']]);
    await expect(text(again, 0)).toBeFocused();
    await app.close();
  } catch (failure) {
    app.process().kill(); // a quit would ask about the unsaved text
    throw failure;
  }
});
