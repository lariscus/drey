import * as path from 'node:path';
import { _electron, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { test, expect, waitForStartupReady } from './fixtures/drey';

/**
 * The line between two columns: dragged, it sets their widths, the text under the reader's eye stays where it is, and
 * the next start shows the same widths with the same tabs and the text that was not saved.
 */
const LONG = Array.from({ length: 80 }, (_, n) => `Paragraph ${n + 1}. ${'The tide table says when the harbour can be entered. '.repeat(5)}`).join('\n\n');

test.use({
  seedVault: { 'Release.md': `# Release\n\n${LONG}\n`, 'Sync.md': `# Sync\n\n${LONG}\n` },
  appConfig: { spellcheck: { enabled: false }, editor: { openDocuments: 'new-tab' } },
  launchArgs: ['--force-device-scale-factor=1'],
});

async function widen(app: ElectronApplication, page: Page): Promise<void> {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(2300, 1000));
  await page.waitForFunction(() => window.innerWidth >= 2260);
}

const columns = (page: Page): Locator => page.locator('app-pane-pager .column');
const tabs = (page: Page): Promise<string[]> => page.locator('app-band-bar .strip .tab .name').allTextContents();
const widths = (page: Page): Promise<number[]> => columns(page).evaluateAll((all) => all.map((column) => Math.round(column.getBoundingClientRect().width)));

/**
 * Where the first paragraph shown in the left column starts. A scroll position is a whole pixel and a line's place is
 * not: the paragraph at the top may stand a fraction above the edge, and the one after it moves when it wraps anew.
 */
const topLine = (page: Page): Promise<{ text: string; top: number }> =>
  columns(page).first().evaluate((column) => {
    const from = column.querySelector('.cm-scroller')!.getBoundingClientRect().top - 2;
    const line = [...column.querySelectorAll('.cm-line')].find((el) => el.getBoundingClientRect().top >= from && el.textContent!.startsWith('Paragraph'))!;
    return { text: line.textContent!.slice(0, 14), top: line.getBoundingClientRect().top };
  });

test('a dragged line, and the same widths, tabs and unsaved text after a restart', async ({ electronApp, page, userDataDir }) => {
  test.setTimeout(180_000);
  await page.locator('app-band-bar .tab.over.active .close').click();
  for (const name of ['Release.md', 'Sync.md']) {
    await page.locator('app-dock[side="left"] .node.file', { hasText: name }).click();
  }
  await widen(electronApp, page);
  await expect(columns(page)).toHaveCount(2);
  await columns(page).last().locator('.cm-line').first().click();
  await page.keyboard.type('not saved ');

  // The reader is in the middle of the left note; its caret is far above.
  await columns(page).first().locator('.cm-scroller').evaluate((el) => (el.scrollTop = 3000));
  await page.waitForTimeout(300);
  await columns(page).first().locator('.cm-scroller').evaluate((el) => {
    const line = [...el.querySelectorAll('.cm-line')].find((l) => l.textContent!.startsWith('Paragraph') && l.getBoundingClientRect().top >= el.getBoundingClientRect().top)!;
    el.scrollTop += line.getBoundingClientRect().top - el.getBoundingClientRect().top;
  });
  await page.waitForTimeout(100);
  const before = await topLine(page);
  const [left] = await widths(page);

  const box = (await page.locator('app-pane-pager .seam').boundingBox())!;
  await page.mouse.move(box.x, 500);
  await page.mouse.down();
  await page.mouse.move(box.x - 60, 500, { steps: 3 });
  await page.mouse.move(box.x - 5000, 500, { steps: 3 });
  await expect.poll(async () => (await widths(page))[0]).toBe(420); // it stops there, and both columns stay
  await page.mouse.move(box.x - 200, 500, { steps: 3 });
  await page.mouse.up();
  const dragged = await widths(page);
  expect(dragged[0]).toBe(left - 200);
  const after = await topLine(page);
  expect(after.text).toBe(before.text);
  expect(Math.abs(after.top - before.top)).toBeLessThan(2);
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
    await widen(app, again);
    await expect.poll(() => widths(again)).toEqual(dragged);
    expect(await tabs(again)).toEqual(open);
    await expect(columns(again).last().locator('.cm-content')).toContainText('not saved');
    await columns(again).last().locator('.cm-content').press('Control+s'); // nothing is asked when it closes
    await expect(again.locator('app-band-bar .is-dirty')).toHaveCount(0);
  } finally {
    await app.close();
  }
});
