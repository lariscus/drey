import { test, expect, type ElectronApplication, type Page } from './fixtures/drey';
import { expectActiveNote } from './fixtures/active-note';

/**
 * req-362: a dock's edge drags as far as the user likes; the only limit is
 * the editor area's minimum (360 x 200 px). In a window too small for the
 * stored sizes the docks give way and the stored sizes stay. A window narrower than the docks need folds
 * them by itself (req-742); a title-bar toggle opens one again over the rule.
 */

const EDITOR_MIN = { width: 360, height: 200 };

test.use({
  seedVault: {
    'Welcome.md': '# Welcome\n\nA note that keeps the editor open while the docks are dragged.\n',
  },
  launchArgs: ['--force-device-scale-factor=1'],
});

async function sizeWindow(app: ElectronApplication, page: Page, width: number, height: number): Promise<void> {
  await app.evaluate(({ BrowserWindow }, size) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (win.webContents.getURL().startsWith('app://')) {
        win.unmaximize();
        win.setContentSize(size.width, size.height);
      }
    }
  }, { width, height });
  await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(width);
}

interface Box {
  readonly width: number;
  readonly height: number;
}

async function boxOf(page: Page, selector: string): Promise<Box> {
  return page.locator(selector).evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { width: Math.round(r.width), height: Math.round(r.height) };
  });
}

const editor = (page: Page): Promise<Box> => boxOf(page, 'main.main-pane');
const dockBox = (page: Page, side: 'left' | 'right' | 'bottom'): Promise<Box> => boxOf(page, `app-dock[side="${side}"]`);
/** The left rail's width: it shares the row with the docks and the editor. */
const rail = async (page: Page): Promise<number> => (await boxOf(page, 'app-rail')).width;

/** Drags a dock's edge to a point of the window. */
async function dragEdge(page: Page, side: 'left' | 'right' | 'bottom', to: { x?: number; y?: number }): Promise<void> {
  const edge = page.locator(`.divider[aria-label="Resize ${side} dock"]`);
  if (side !== 'bottom' && (await edge.count()) === 0) {
    // Folded by the window's width (req-742): the toggle opens it over the rule.
    await page.locator(`app-titlebar .dock-toggle[data-dock-toggle="${side}"]`).click();
    await expect(edge).toBeVisible();
  }
  const box = await page.locator(`.divider[aria-label="Resize ${side} dock"]`).boundingBox();
  if (!box) {
    throw new Error(`no ${side} dock edge`);
  }
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x ?? from.x, to.y ?? from.y, { steps: 8 });
  await page.mouse.up();
}

function storedSizes(page: Page): Promise<{ leftW: number; rightW: number; bottomH: number }> {
  return page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('drey.dock') ?? '{}') as {
      active: string;
      views: Record<string, { leftW: number; rightW: number; bottomH: number }>;
    };
    const { leftW, rightW, bottomH } = saved.views[saved.active];
    return { leftW, rightW, bottomH };
  });
}

async function openNote(page: Page): Promise<void> {
  await page.locator('app-files-panel .node.file', { hasText: 'Welcome.md' }).click();
  await expectActiveNote(page, 'Welcome.md');
}

/** Two fitted docks round down, so the editor holds its minimum or one pixel more. */
async function atEditorMinWidth(page: Page): Promise<void> {
  await expect
    .poll(async () => (await editor(page)).width - EDITOR_MIN.width)
    .toBeLessThanOrEqual(1);
  expect((await editor(page)).width).toBeGreaterThanOrEqual(EDITOR_MIN.width);
}

test.describe('dock sizes (req-362)', () => {
  test('a side dock drags past the old 560 px and stops at the editor minimum', async ({ page, electronApp }) => {
    await sizeWindow(electronApp, page, 1600, 900);
    await openNote(page);
    const rightBefore = (await dockBox(page, 'right')).width;

    await dragEdge(page, 'left', { x: 1590 });
    expect((await editor(page)).width).toBe(EDITOR_MIN.width);
    expect((await dockBox(page, 'left')).width).toBe(1600 - (await rail(page)) - EDITOR_MIN.width - 2 - rightBefore);
    expect((await dockBox(page, 'left')).width).toBeGreaterThan(560);
    expect((await dockBox(page, 'right')).width).toBe(rightBefore);
    await page.screenshot({ path: test.info().outputPath('left-at-limit-1600.png') });

    await dragEdge(page, 'left', { x: (await rail(page)) + 300 });
    await dragEdge(page, 'right', { x: 10 });
    expect((await editor(page)).width).toBe(EDITOR_MIN.width);
    expect((await dockBox(page, 'left')).width).toBe(300);
    expect((await dockBox(page, 'right')).width).toBe(1600 - (await rail(page)) - EDITOR_MIN.width - 2 - 300);
    await page.screenshot({ path: test.info().outputPath('right-at-limit-1600.png') });
  });

  test('the bottom dock drags past the old 680 px and stops at the editor minimum', async ({ page, electronApp }) => {
    await sizeWindow(electronApp, page, 1600, 1200);
    await openNote(page);
    await page.locator('app-dock[side="left"] app-panel-frame:not(.closed) .head').first().click({ button: 'right' });
    await page.locator('.ctx-menu [role="menuitem"]', { hasText: 'bottom' }).click();
    await expect(page.locator('app-dock[side="bottom"] app-panel-frame')).toHaveCount(1);

    await dragEdge(page, 'bottom', { y: 5 });
    expect((await editor(page)).height).toBe(EDITOR_MIN.height);
    expect((await dockBox(page, 'bottom')).height).toBeGreaterThan(680);
    await page.screenshot({ path: test.info().outputPath('bottom-at-limit-1200.png') });
  });

  test('in a small window the docks give way, the stored sizes stay, and a large window restores them', async ({
    page,
    electronApp,
  }) => {
    await sizeWindow(electronApp, page, 1900, 1100);
    await openNote(page);
    await page.locator('app-dock[side="left"] app-panel-frame:not(.closed) .head').first().click({ button: 'right' });
    await page.locator('.ctx-menu [role="menuitem"]', { hasText: 'bottom' }).click();
    await dragEdge(page, 'left', { x: (await rail(page)) + 700 });
    await dragEdge(page, 'right', { x: 1900 - 600 });
    await dragEdge(page, 'bottom', { y: 400 });
    const stored = await storedSizes(page);
    expect(stored.leftW).toBe(700);
    expect(stored.rightW).toBe(600);
    expect(stored.bottomH).toBeGreaterThan(500);
    await page.screenshot({ path: test.info().outputPath('wide-docks-1900.png') });

    // 900 px is too narrow for the side docks: both fold by themselves, the editor takes the width (req-742).
    await sizeWindow(electronApp, page, 900, 560);
    await expect.poll(async () => (await dockBox(page, 'left')).width).toBe(0);
    expect((await dockBox(page, 'right')).width).toBe(0);
    expect((await editor(page)).width).toBeGreaterThan(EDITOR_MIN.width);
    expect((await editor(page)).height).toBe(EDITOR_MIN.height);
    expect(await storedSizes(page)).toEqual(stored);
    await page.screenshot({ path: test.info().outputPath('small-window-900.png') });

    // The left dock opened again over the rule and dragged against the limit: the editor keeps its minimum.
    await dragEdge(page, 'left', { x: 890 });
    await atEditorMinWidth(page);
    await dragEdge(page, 'bottom', { y: 5 });
    expect((await editor(page)).height).toBe(EDITOR_MIN.height);
    await page.screenshot({ path: test.info().outputPath('small-window-900-at-limit.png') });
  });

  test('a window grown again shows the stored sizes', async ({ page, electronApp }) => {
    await sizeWindow(electronApp, page, 1900, 1100);
    await openNote(page);
    await dragEdge(page, 'left', { x: (await rail(page)) + 700 });
    await dragEdge(page, 'right', { x: 1900 - 600 });

    await sizeWindow(electronApp, page, 900, 700);
    await expect.poll(async () => (await dockBox(page, 'left')).width).toBe(0);
    await sizeWindow(electronApp, page, 1900, 1100);
    await expect.poll(async () => (await dockBox(page, 'left')).width).toBe(700);
    expect((await dockBox(page, 'right')).width).toBe(600);
  });
});
