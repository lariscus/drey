import * as path from 'node:path';
import { _electron, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { test, expect, waitForStartupReady } from './fixtures/drey';

/**
 * Areas of the document area (ADR-0156): *Divide right* gives the document with the caret a tab row of its own, the line
 * between two areas moves, a killed program starts with the same areas and the text that was not saved, a narrow window
 * shows them joined and gives them back where he read, and an area goes with its last tab. *Divide down* the same with heights.
 * A tab goes to another area by drag and by key and loses nothing on the way.
 */
const LONG = Array.from({ length: 80 }, (_, n) => `Paragraph ${n + 1}. ${'The tide table says when the harbour can be entered. '.repeat(5)}`).join('\n\n');
const NOTES = ['Harbour.md', 'Release.md', 'Sync.md'];

test.use({
  seedVault: Object.fromEntries(NOTES.map((name) => [name, `# ${name}\n\n${LONG}\n`])),
  appConfig: { spellcheck: { enabled: false }, editor: { openDocuments: 'new-tab' } },
  launchArgs: ['--force-device-scale-factor=1'],
});

async function resize(app: ElectronApplication, page: Page, width: number, height = 1000): Promise<void> {
  await app.evaluate(({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0]?.setSize(w, h), [width, height] as const);
  await page.waitForFunction(([w, h]) => Math.abs(window.innerWidth - w) <= 40 && Math.abs(window.innerHeight - h) <= 60, [width, height] as const);
}

/** Kills the program (a quit would ask about unsaved text) once the session is written, and starts it again. */
async function killAndStart(running: ElectronApplication, page: Page, userDataDir: string): Promise<{ readonly app: ElectronApplication; readonly again: Page }> {
  await page.waitForTimeout(3_500); // the session writes its places and the unsaved text at the latest after 3 s
  const env = await running.evaluate(({ session }) => {
    session.defaultSession.flushStorageData();
    return { ...process.env } as Record<string, string>;
  });
  const pid = await running.evaluate(() => process.pid);
  const gone = running.waitForEvent('close');
  process.kill(pid, 'SIGKILL');
  await gone;
  const app = await _electron.launch({ args: [path.resolve(__dirname, '..'), `--user-data-dir=${userDataDir}`, '--force-device-scale-factor=1'], env });
  const isMain = (candidate: Page): boolean => candidate.url().startsWith('app://');
  const again = app.windows().find(isMain) ?? (await app.waitForEvent('window', { predicate: isMain, timeout: 60_000 }));
  await waitForStartupReady(again, app);
  return { app, again };
}

async function openNotes(app: ElectronApplication, page: Page): Promise<void> {
  await page.locator('app-band-bar .tab.over.active .close').click();
  for (const name of NOTES) {
    await page.locator('app-dock[side="left"] .node.file', { hasText: name }).click();
  }
  await resize(app, page, 2000);
  await expect.poll(() => tabs(page)).toEqual([NOTES]);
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
  await openNotes(electronApp, page);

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

  const { app, again } = await killAndStart(electronApp, page, userDataDir);
  try {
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

test('areas above each other: divided down, dragged, killed, joined in a low window and closed', async ({ electronApp, page, userDataDir }) => {
  test.setTimeout(180_000);
  await openNotes(electronApp, page);
  const heights = (of: Page): Promise<number[]> => areas(of).evaluateAll((all) => all.map((area) => Math.round(area.getBoundingClientRect().height)));

  // Release below Harbour, Sync beside both.
  await text(page, 0).locator('.cm-line').first().click();
  await page.keyboard.press('Alt+Shift++');
  await page.locator('app-dock[side="left"] .node.file', { hasText: 'Release.md' }).click();
  await text(page, 0).locator('.cm-line').first().click();
  await page.keyboard.press('Alt+Shift+-');
  await expect.poll(() => tabs(page)).toEqual([['Harbour.md'], ['Release.md'], ['Sync.md']]);
  await expect(text(page, 1)).toBeFocused();
  await page.keyboard.type('not saved ');

  const [upper, lower, beside] = await heights(page);
  expect(Math.abs(upper - lower)).toBeLessThanOrEqual(1);
  expect(beside).toBe(upper + lower + 1);

  // Resize goes from the line beside to the line above by an arrow of its direction.
  await page.keyboard.press('Control+Shift+P');
  await page.keyboard.type('Resize');
  await page.keyboard.press('Enter');
  const line = page.locator('.seam.divider-y');
  await expect(page.locator('.seam.divider-x')).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(line).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect.poll(async () => (await heights(page))[0]).toBe(upper - 24);
  await page.keyboard.press('Enter');
  await expect(text(page, 1)).toBeFocused();

  const box = (await line.boundingBox())!;
  await page.mouse.move(box.x + 200, box.y);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + 5000, { steps: 3 });
  await expect.poll(async () => (await heights(page))[1]).toBe(240);
  await page.mouse.move(box.x + 200, box.y + 60, { steps: 3 });
  await page.mouse.up();
  const dragged = await heights(page);
  expect(dragged[0]).toBe(upper - 24 + 60);

  const { app, again } = await killAndStart(electronApp, page, userDataDir);
  try {
    await resize(app, again, 2000);
    await expect.poll(() => heights(again)).toEqual(dragged);
    expect(await tabs(again)).toEqual([['Harbour.md'], ['Release.md'], ['Sync.md']]);
    await expect(text(again, 1)).toContainText('not saved');

    // Too low for two: the lower area joins the upper one, and comes back where he read.
    await text(again, 1).locator('.cm-line').first().click();
    await areas(again).nth(1).locator('.cm-scroller').evaluate((el) => (el.scrollTop = 1500));
    await again.waitForTimeout(400);
    const place = await topLine(again, 1);
    await resize(app, again, 2000, 520);
    await expect.poll(() => tabs(again)).toEqual([['Harbour.md', 'Release.md'], ['Sync.md']]);
    await expect(text(again, 0)).toBeFocused();
    await expect.poll(() => topLine(again, 0)).toBe(place);
    await resize(app, again, 2000);
    await expect.poll(() => heights(again)).toEqual(dragged);
    await expect(text(again, 1)).toBeFocused();
    await expect.poll(() => topLine(again, 1)).toBe(place);

    await again.keyboard.press('Control+s');
    await expect(again.locator('app-band-bar .is-dirty')).toHaveCount(0);
    await areas(again).nth(0).locator('.tab.over .close').click();
    await expect.poll(() => tabs(again)).toEqual([['Release.md'], ['Sync.md']]);
    expect(new Set(await heights(again)).size).toBe(1);
    await expect(text(again, 0)).toBeFocused();
    await app.close();
  } catch (failure) {
    app.process().kill(); // a quit would ask about the unsaved text
    throw failure;
  }
});

test('a tab goes to an edge, into another row and back by drag and key, and loses nothing', async ({ electronApp, page }) => {
  test.setTimeout(120_000);
  await openNotes(electronApp, page);
  const landing = page.locator('app-area-row > .landing');
  const boxes = (): Promise<string> => page.locator('app-pane-pager, app-band-bar .tab, .cm-scroller').evaluateAll((all) => JSON.stringify(all.map((el) => el.getBoundingClientRect())));
  const drag = async (name: string, x: number, y: number): Promise<void> => {
    const tab = (await page.locator('app-band-bar .tab:not(.away)', { hasText: name }).boundingBox())!;
    await page.mouse.move(tab.x + 40, tab.y + 12);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 5 });
  };

  const sync = page.locator('app-pane-leaf', { has: page.locator('.cm-content', { hasText: 'Sync.md' }) });
  await sync.locator('.cm-line').first().click();
  await page.keyboard.type('not saved ');
  await sync.locator('.cm-scroller').evaluate((el) => (el.scrollTop = 2000));
  await page.waitForTimeout(400);
  const lineOf = (): Promise<string> =>
    sync.locator('.cm-scroller').evaluate((scroller) => {
      const from = scroller.getBoundingClientRect().top;
      return [...scroller.querySelectorAll('.cm-line')].find((el) => el.getBoundingClientRect().bottom > from + 2 && el.textContent !== '')?.textContent?.slice(0, 14) ?? '';
    });
  const place = await lineOf();

  // The lower half is marked and nothing else moves; Escape and a release over a panel leave everything as it was.
  const row = (await areas(page).first().boundingBox())!;
  const still = await boxes();
  await drag('Sync.md', row.x + row.width / 2, row.y + row.height - 40);
  await expect(landing).toBeVisible();
  const mark = (await landing.boundingBox())!;
  expect(Math.abs(mark.y - (row.y + row.height / 2))).toBeLessThanOrEqual(1);
  expect(await boxes()).toBe(still);
  await page.keyboard.press('Escape');
  await expect(landing).toHaveCount(0);
  await page.mouse.up();
  await drag('Sync.md', 150, 600);
  await expect(landing).toHaveCount(0);
  await page.mouse.up();
  expect(await tabs(page)).toEqual([NOTES]);

  await drag('Sync.md', row.x + row.width / 2, row.y + row.height - 40);
  await page.mouse.up();
  await expect.poll(() => tabs(page)).toEqual([['Harbour.md', 'Release.md'], ['Sync.md']]);
  await expect(text(page, 1)).toBeFocused();
  await expect.poll(lineOf).toBe(place);
  expect((await areas(page).nth(1).boundingBox())!.y).toBeGreaterThan(row.y + 100);
  await page.keyboard.press('Control+z');
  await expect(text(page, 1)).not.toContainText('not saved');
  await page.keyboard.press('Control+y');
  await expect(text(page, 1)).toContainText('not saved');

  // Into the other row, before the tab that stands there, and back by key.
  const lone = (await areas(page).nth(1).locator('.tab.over').boundingBox())!;
  const before = await boxes();
  await drag('Harbour.md', lone.x + 10, lone.y + 12);
  await expect(areas(page).nth(1).locator('.drop-line')).toHaveCount(1);
  expect(await boxes()).toBe(before);
  await page.mouse.up();
  await expect.poll(() => tabs(page)).toEqual([['Release.md'], ['Harbour.md', 'Sync.md']]);
  await page.keyboard.press('Control+Alt+Shift+ArrowUp');
  await expect.poll(() => tabs(page)).toEqual([['Release.md', 'Harbour.md'], ['Sync.md']]);
  await expect(text(page, 0).last()).toBeFocused();

  // F6 goes through both areas, also without the panels.
  const shown = (): Promise<number> => page.locator('app-pane-leaf').count();
  const round = async (steps: number): Promise<string[]> => {
    const seen: string[] = [];
    for (let step = 0; step < steps; step++) {
      await page.keyboard.press('F6');
      await page.waitForTimeout(100);
      seen.push(await page.evaluate(() => document.activeElement?.closest('app-pane-leaf')?.querySelector('.cm-content')?.textContent?.match(/(\w+)\.md/)?.[1] ?? 'panel'));
    }
    return seen;
  };
  await page.keyboard.press('Control+Alt+z');
  await expect(page.locator('app-dock[side="left"]')).toBeHidden();
  const texts = await shown();
  const seen = await round(texts);
  expect([...seen].sort()).toEqual(['Harbour', 'Release', 'Sync'].slice(0, texts));
  await page.keyboard.press('Control+Alt+z');

  // A pinned tab moves too and stays pinned; its area goes with it.
  await sync.locator('.cm-line').first().click();
  await sync.locator('.cm-scroller').evaluate((el) => (el.scrollTop = 1500));
  await page.waitForTimeout(400);
  const later = await lineOf();
  await areas(page).nth(1).locator('.tab.over').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Pin tab' }).click();
  await areas(page).nth(1).locator('.tab.over').click({ button: 'right' });
  await page.getByRole('menuitem', { name: /^Move to upper area/ }).click();
  await expect.poll(() => tabs(page)).toEqual([['Release.md', 'Harbour.md', 'Sync.md']]);
  await expect(page.locator('app-band-bar .tab.over .pin')).toHaveCount(1);
  await expect.poll(lineOf).toBe(later);
  await expect(sync.locator('.cm-content')).toBeFocused();
  await page.keyboard.press('Control+s');
  await expect(page.locator('app-band-bar .is-dirty')).toHaveCount(0);
});
