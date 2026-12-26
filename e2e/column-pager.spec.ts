import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from '@playwright/test';
import { test, expect } from './fixtures/drey';

/**
 * The band (req-763 – req-768, req-775, req-796): the document area is one band of
 * documents seen through a fixed aperture. The bar over the columns draws every document as a tab, the columns
 * are the slots, and the band stops at its ends: with at least as many documents as columns no slot is empty,
 * and `‹ ›` are dead once the first or the last document is in view. The open card is the tab of the column he
 * works in -- the active entry's only while he works in no column -- with the outline in the muted accent on its
 * three sides and on the frame of its column (req-796, D-193); a click into a column moves it, not the band.
 *
 * The launch isolates its user-data and home (`fixtures/drey.ts`), so it never meets the owner's vault or engine,
 * but it opens a window, which the owner runs.
 */
test.use({
  seedVault: {
    'Garden/Garden plan 2027.md': '# Garden plan 2027\n\nThe beds on the south side get the most light.\n',
    'Garden/Rain barrel.md': '# Rain barrel\n\nThe barrel holds 200 litres.\n',
    'Garden/Seed list.md': '# Seed list\n\nTomatoes, peppers, herbs.\n',
  },
  // Each open from the Files panel is to land beside the last: the default, `replace`, closes the clean tab it leaves,
  // and one document makes no band.
  appConfig: { spellcheck: { enabled: false }, editor: { openDocuments: 'new-tab' } },
  launchArgs: ['--force-device-scale-factor=1'],
});

/** Two readable columns of 768 px beside the docks need about 2300 px; 1600 px leaves room for one. */
const WIDE = 2300;
const NARROW = 1600;

async function resize(electronApp: ElectronApplication, page: Page, width: number): Promise<void> {
  await electronApp.evaluate(({ BrowserWindow }, w) => {
    const win = BrowserWindow.getAllWindows()[0];
    win?.unmaximize();
    win?.setSize(w, 1240);
  }, width);
  await page.waitForFunction((w) => window.innerWidth >= w - 40 && window.innerWidth <= w, width);
}

async function open(page: Page, name: string): Promise<void> {
  await page.locator('app-dock[side="left"] .node.file', { hasText: name }).click();
}

/** A fresh profile opens today's daily note; the band is to hold what the test opens, and nothing else. */
async function closeStartDocument(page: Page): Promise<void> {
  await page.locator('app-band-bar .tab.over.active .close').click();
  await expect(page.locator('app-band-bar .strip .tab')).toHaveCount(0);
}

async function openAll(page: Page): Promise<void> {
  await page.locator('app-dock[side="left"] .node', { hasText: 'Garden' }).first().click();
  await open(page, 'Garden plan 2027.md');
  await open(page, 'Rain barrel.md');
  await open(page, 'Seed list.md');
}

/** The names of the bar's tabs in band order (the cards drawn over the strip are not among them). */
async function band(page: Page): Promise<string[]> {
  return (await page.locator('app-band-bar .strip .tab .name').allTextContents()).map((t) => t.trim());
}

/** The open card: the tab of the column he works in, else the active entry's -- the one drawn over the strip, merged into its column. */
function active(page: Page) {
  return page.locator('app-band-bar .tab.over.active .name');
}

/** The outline, the muted accent on the open card from two columns on. */
function outlined(page: Page) {
  return page.locator('app-band-bar .tab.over.outline .name');
}

test('three documents in two columns: the bar holds the band, no column is empty, `‹ ›` stop at the ends', async ({
  electronApp,
  page,
}) => {
  await closeStartDocument(page);
  await openAll(page);
  await resize(electronApp, page, WIDE);

  const bar = page.locator('app-band-bar');
  await expect(bar).toBeVisible();
  await expect(page.locator('app-pane-pager > app-band-bar')).toHaveCount(1);
  await expect(page.locator('app-pane-pager app-tab-bar')).toHaveCount(0); // a band pane draws no tab strip of its own
  await expect(page.locator('app-pane-pager .column')).toHaveCount(2);
  await expect(page.locator('app-pane-pager .column.gap')).toHaveCount(0);
  await expect(bar.locator('.slider')).toHaveAttribute('max', '3'); // two readable columns fit, a third is narrower
  await expect(bar.locator('.count')).toHaveText('2');

  // Each document entered right after the one before: the band is in the order they were opened.
  const order = await band(page);
  expect(order).toHaveLength(3);
  expect(order[0]).toContain('Garden plan');
  expect(order[2]).toContain('Seed list');

  // The last document is active and in view: the band stops here, `›` is dead, `‹` pulls.
  await expect(active(page)).toContainText('Seed list');
  const previous = bar.locator('button.turn.previous');
  const next = bar.locator('button.turn:not(.previous)');
  await expect(next).toBeDisabled();
  await expect(previous).toBeEnabled();
  await expect(page.locator('app-pane-pager .column.gap')).toHaveCount(0);

  // `‹` moves the aperture one document; the names keep their order, and at the first one it is dead.
  await previous.click();
  expect(await band(page)).toEqual(order);
  await expect(previous).toBeDisabled();
  await expect(next).toBeEnabled();
  await expect(page.locator('app-pane-pager .column')).toHaveCount(2);
  await expect(page.locator('app-pane-pager .column.gap')).toHaveCount(0);

  // `Ctrl+Alt+→` makes the neighbour active; near the end it does not carry the aperture past the last document.
  await page.keyboard.press('Control+Alt+ArrowRight');
  await expect(active(page)).toContainText('Rain barrel');
  await expect(page.locator('app-pane-pager .column.gap')).toHaveCount(0);
  await page.keyboard.press('Control+Alt+ArrowRight');
  await expect(active(page)).toContainText('Seed list');
  await expect(next).toBeDisabled();
  await page.screenshot({ path: test.info().outputPath('band-last-document.png') });
});

test('a click into a side column moves the open card, its frame and its outline, not the band; a click on a tab pulls it to the middle', async ({
  electronApp,
  page,
}) => {
  await closeStartDocument(page);
  await openAll(page);
  await resize(electronApp, page, WIDE);
  const bar = page.locator('app-band-bar');
  await bar.locator('button.turn.previous').click(); // the first and the second document in view
  await expect(bar.locator('button.turn.previous')).toBeDisabled();
  const before = (await active(page).textContent())?.trim();

  // He writes in the open column: the open card is the outlined one, and the only card over the strip.
  const columns = page.locator('app-pane-pager .column');
  await expect(columns.first()).toHaveClass(/frame/);
  await expect(outlined(page)).toHaveText(before ?? '');
  await expect(bar.locator('.tab.over')).toHaveCount(1);
  await page.screenshot({ path: test.info().outputPath('band-outline-open-column.png') });

  // A click into the side column: the band does not move; the open card, the outline and the frame go with it.
  await columns.last().locator('.cm-content').click();
  await expect(columns.last()).toHaveClass(/frame/);
  await expect(columns.first()).not.toHaveClass(/frame/);
  await expect(columns.first().locator('span.path')).toContainText('Garden plan 2027'); // the band did not move
  await expect(outlined(page)).toContainText('Rain barrel');
  await expect(active(page)).toContainText('Rain barrel'); // the document he activated
  await expect(bar.locator('.tab.over')).toHaveCount(1);
  await expect(bar.locator('.strip .tab.inv', { hasText: 'Garden plan' })).toHaveCount(1); // the middle one: on the fill
  await page.screenshot({ path: test.info().outputPath('band-outline-side-column.png') });

  // A plain click on that open card pulls nothing, as on any active tab: the band stays.
  await bar.locator('.tab.over').click();
  await expect(columns.first().locator('span.path')).toContainText('Garden plan 2027');
  await expect(active(page)).toContainText('Rain barrel');

  // A tab of the band: that document is pulled in and the caret goes with it.
  await bar.locator('.strip .tab', { hasText: 'Seed list' }).click();
  await expect(active(page)).toContainText('Seed list');
  await expect(outlined(page)).toContainText('Seed list');
  await expect(page.locator('app-pane-pager .column.gap')).toHaveCount(0);
});

test('the slider sets the number of columns and a narrow window shows one column without it', async ({
  electronApp,
  page,
}) => {
  await closeStartDocument(page);
  await openAll(page);
  await resize(electronApp, page, WIDE);
  const bar = page.locator('app-band-bar');

  await bar.locator('.slider').fill('3');
  await expect(page.locator('app-pane-pager .column')).toHaveCount(3);
  await expect(bar.locator('.count')).toHaveText('3');
  await page.screenshot({ path: test.info().outputPath('band-three-columns.png') });

  await bar.locator('.slider').fill('1');
  await expect(page.locator('app-pane-pager .column')).toHaveCount(1);
  await expect(bar.locator('.count')).toHaveText('1');
  await expect(bar.locator('.strip .tab')).toHaveCount(3); // nothing closed
  await expect(bar.locator('.tab.over.outline')).toHaveCount(0); // one column: nothing to tell apart, no outline
  await page.screenshot({ path: test.info().outputPath('band-one-column.png') });

  await resize(electronApp, page, NARROW);
  await expect(page.locator('app-pane-pager .column')).toHaveCount(1);
  await expect(bar.locator('.slider')).toHaveCount(0);
  await expect(bar.locator('.strip .tab')).toHaveCount(3);
});

test('`Ctrl+Enter` in the quick switcher shows two notes at 1600 px; a narrower window hides the pair, the slider ends it', async ({
  electronApp,
  page,
}) => {
  await closeStartDocument(page);
  await page.locator('app-dock[side="left"] .node', { hasText: 'Garden' }).first().click();
  await open(page, 'Garden plan 2027.md');
  await resize(electronApp, page, NARROW);
  const bar = page.locator('app-band-bar');
  const columns = page.locator('app-pane-pager .column');

  await page.keyboard.press('Control+p');
  await page.keyboard.type('Rain barrel');
  await page.keyboard.press('Control+Enter');
  await expect(columns).toHaveCount(2);
  await expect(columns.first().locator('span.path')).toContainText('Garden plan 2027');
  await expect(columns.last()).toHaveClass(/frame/);
  await page.keyboard.type('XX'); // the keyboard is in the opened note
  await expect(columns.last().locator('.cm-content')).toContainText('XX');
  await expect(bar.locator('.slider')).toHaveAttribute('max', '2');

  await resize(electronApp, page, 1400);
  await expect(columns).toHaveCount(1);
  await resize(electronApp, page, NARROW);
  await expect(columns).toHaveCount(2);

  await bar.locator('.slider').fill('1');
  await expect(columns).toHaveCount(1);
  await expect(bar.locator('.slider')).toHaveCount(0);
});

test('one document: one column, both arrows dead, no empty slot, no outline', async ({ electronApp, page }) => {
  await closeStartDocument(page);
  await page.locator('app-dock[side="left"] .node', { hasText: 'Garden' }).first().click();
  await open(page, 'Seed list.md');
  await resize(electronApp, page, WIDE);

  const bar = page.locator('app-band-bar');
  await expect(bar.locator('.strip .tab')).toHaveCount(1);
  await expect(page.locator('app-pane-pager .column')).toHaveCount(1);
  await expect(page.locator('app-pane-pager .column.gap')).toHaveCount(0);
  await expect(page.locator('app-pane-pager .column.frame')).toHaveCount(0);
  await expect(bar.locator('.tab.over.outline')).toHaveCount(0); // the open card is the single view's, unmarked
  await expect(bar.locator('button.turn.previous')).toBeDisabled();
  await expect(bar.locator('button.turn:not(.previous)')).toBeDisabled();
});

const DIAGRAM_XML =
  '<mxfile><diagram name="Page-1"><mxGraphModel><root>' +
  '<mxCell id="0"/><mxCell id="1" parent="0"/>' +
  '<mxCell id="2" value="Box" style="rounded=0;whiteSpace=wrap;html=1;" vertex="1" parent="1">' +
  '<mxGeometry x="40" y="40" width="120" height="60" as="geometry"/></mxCell>' +
  '</root></mxGraphModel></diagram></mxfile>';

/** The draw.io editor is a separate download (`npm run fetch:drawio`); without it the built plugin has no `webapp/`. */
const drawioWebapp = path.resolve(__dirname, '..', 'dist-electron', 'plugins', 'drawio', 'webapp', 'index.html');

test.describe('a diagram in a column (D-193)', () => {
  test.skip(!fs.existsSync(drawioWebapp), 'draw.io web app not fetched (npm run fetch:drawio)');

  test.use({
    seedVault: {
      'Garden/Garden plan 2027.md': '# Garden plan 2027\n\nThe beds on the south side get the most light.\n',
      'Garden/Rain barrel.md': '# Rain barrel\n\nThe barrel holds 200 litres.\n',
      'Garden/Bed plan.drawio': DIAGRAM_XML,
    },
  });

  test('a click into the diagram moves the open card, the outline and the frame to it; the band stays', async ({
    electronApp,
    page,
  }) => {
    await closeStartDocument(page);
    await page.locator('app-dock[side="left"] .node', { hasText: 'Garden' }).first().click();
    await open(page, 'Garden plan 2027.md');
    await open(page, 'Bed plan.drawio');
    await open(page, 'Rain barrel.md');
    await resize(electronApp, page, WIDE);
    const columns = page.locator('app-pane-pager .column');
    const bar = page.locator('app-band-bar');
    // The last document opened is active; the diagram is the column beside it.
    await expect(columns).toHaveCount(2);
    await expect(columns.first().locator('iframe.drawio-frame')).toBeVisible({ timeout: 30_000 });
    await columns.last().locator('.cm-content').click(); // he writes in the editor
    await expect(columns.last()).toHaveClass(/frame/);
    await expect(active(page)).toContainText('Rain barrel');

    // A click into the diagram's own frame fires no mousedown in the document around it: its focus moves the mark.
    await page
      .frameLocator('iframe.drawio-frame')
      .locator('.geDiagramContainer')
      .click({ position: { x: 400, y: 400 }, timeout: 30_000 });
    await expect(columns.first()).toHaveClass(/frame/);
    await expect(columns.last()).not.toHaveClass(/frame/);
    await expect(outlined(page)).toContainText('Bed plan');
    await expect(active(page)).toContainText('Bed plan'); // the document he activated
    await expect(bar.locator('.tab.over')).toHaveCount(1);
    await expect(columns.last().locator('span.path')).toContainText('Rain barrel'); // the band did not move
    await page.screenshot({ path: test.info().outputPath('band-diagram-activated.png') });

    // Back in the editor: the mark follows.
    await columns.last().locator('.cm-content').click();
    await expect(columns.last()).toHaveClass(/frame/);
    await expect(columns.first()).not.toHaveClass(/frame/);
    await expect(active(page)).toContainText('Rain barrel');
  });
});

test.describe('the arrows in three columns (D-194)', () => {
  const NOTES: Record<string, string> = {};
  for (const n of [1, 2, 3, 4, 5, 6]) {
    NOTES[`Garden/Note ${n}.md`] = `# Note ${n}\n\nLine of note ${n}.\n`;
  }

  test.use({ seedVault: NOTES });

  test('after `›` typing lands in the column that carries the mark: the caret\'s document, though it changed columns', async ({
    electronApp,
    page,
  }) => {
    await closeStartDocument(page);
    await page.locator('app-dock[side="left"] .node', { hasText: 'Garden' }).first().click();
    for (const n of [1, 2, 3, 4, 5, 6]) {
      await open(page, `Note ${n}.md`);
    }
    await resize(electronApp, page, 2400);
    await page.locator('app-titlebar button[aria-label="Hide left dock"]').click();
    await page.locator('app-titlebar button[aria-label="Hide right dock"]').click();
    const columns = page.locator('app-pane-pager .column');
    await expect(columns).toHaveCount(3); // Notes 4, 5 and 6, the last one active

    // He writes in the middle column (Note 5); `‹` leaves the caret with its document, now in the right column.
    await columns.nth(1).locator('.cm-content').click();
    await page.locator('app-band-bar button.turn.previous').click();
    await expect(columns.nth(2).locator('span.path')).toContainText('Note 5');
    await expect(columns.nth(2)).toHaveClass(/frame/);

    // He writes in the middle column again (Note 4); `›` leaves it in view, now in the left column, while the other
    // two columns show other documents. Typing goes where the mark is -- not to the column that switched last.
    await columns.nth(1).locator('.cm-content').click();
    await page.locator('app-band-bar button.turn:not(.previous)').click();
    await expect(columns.nth(0).locator('span.path')).toContainText('Note 4');
    await expect(columns.nth(0)).toHaveClass(/frame/);
    await expect(columns.nth(2)).not.toHaveClass(/frame/);
    await page.keyboard.type('XX');
    await expect(columns.nth(0).locator('.cm-content')).toContainText('XX');
    for (const at of [1, 2]) {
      await expect(columns.nth(at).locator('.cm-content')).not.toContainText('XX');
    }
  });
});
