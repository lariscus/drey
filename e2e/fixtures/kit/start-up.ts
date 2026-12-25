import { expect, type ElectronApplication, type Page } from '@playwright/test';

/**
 * Waits for the start-up handover: the renderer has restored the session and opened the daily note
 * (`<html data-startup="ready">`, absent in a fresh document until then) and main has shown the window. A fixture
 * timeout fails with a clear message, never hangs. After `page.reload()` call `waitForStartup(page)` before acting.
 */
export async function waitForStartupReady(page: Page, electronApp: ElectronApplication, timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  try {
    await page.waitForFunction(() => document.documentElement.dataset['startup'] === 'ready', undefined, { timeout: timeoutMs });
    while (Date.now() < deadline) {
      const shown = await electronApp.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().some((win) => win.webContents.getURL().startsWith('app://') && win.isVisible()),
      );
      if (shown) {
        return;
      }
      await page.waitForTimeout(50);
    }
  } catch (error) {
    throw new Error(`the app never finished start-up within ${timeoutMs} ms (no data-startup="ready" on <html>, or the main window stayed hidden): ${String(error)}`);
  }
  throw new Error(`the main window stayed hidden for ${timeoutMs} ms after start-up was ready`);
}

/** A rectangle of the screen, as Electron names one. */
export interface ScreenArea {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** How much of `a` lies in `b`. */
function sharedArea(a: ScreenArea, b: ScreenArea): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return Math.max(0, width) * Math.max(0, height);
}

/**
 * Where `win` goes so that `cursor` is not over it: right of, left of, below or above it, the first that keeps the
 * window whole on its own display `area`. A screen too small for that (a CI runner's, or a pointer resting in the
 * middle) gets the place that keeps most of it there, the rest off the edge. Never a place that lies mostly on one of
 * the `others`: its scale factor may differ, and the CSS size of the page with it. Null: the window stays.
 */
export function placeOffCursor(win: ScreenArea, cursor: { readonly x: number; readonly y: number }, area: ScreenArea, others: readonly ScreenArea[] = []): { readonly x: number; readonly y: number } | null {
  if (cursor.x < win.x || cursor.x >= win.x + win.width || cursor.y < win.y || cursor.y >= win.y + win.height) {
    return null;
  }
  const places = [
    { x: cursor.x + 48, y: win.y },
    { x: cursor.x - 48 - win.width, y: win.y },
    { x: win.x, y: cursor.y + 48 },
    { x: win.x, y: cursor.y - 48 - win.height },
  ].map((place) => ({ place, at: { ...win, ...place } }));
  const kept = places
    .map(({ place, at }) => ({ place, at, share: sharedArea(at, area) }))
    .filter(({ at, share }) => share > 0 && others.every((other) => sharedArea(at, other) < share));
  // The sort is stable: of places that keep as much, the first above.
  return kept.sort((a, b) => b.share - a.share)[0]?.place ?? null;
}

/**
 * Moves the main window off the real mouse pointer (milestone 910). The workers' windows open and close
 * at one place on the screen all the time; each time the window under a resting OS pointer changes, Windows tells that
 * window that the real mouse came or left, and Chromium's hover follows the real pointer instead of the test's: a hover
 * card, a clock shown only under the pointer went away mid-test (seen beside other workers only). A window the pointer
 * is not over is told nothing. Nothing in the suite depends on where the window stands.
 */
export async function moveFromUnderTheCursor(electronApp: ElectronApplication): Promise<void> {
  const now = await electronApp.evaluate(({ BrowserWindow, screen }) => {
    const win = BrowserWindow.getAllWindows().find((candidate) => candidate.webContents.getURL().startsWith('app://'));
    if (win === undefined || win.isMaximized() || win.isFullScreen()) return null;
    const own = screen.getDisplayMatching(win.getBounds());
    const others = screen.getAllDisplays().filter((display) => display.id !== own.id);
    return { win: win.getBounds(), cursor: screen.getCursorScreenPoint(), area: own.workArea, others: others.map((display) => display.bounds) };
  });
  const place = now === null ? null : placeOffCursor(now.win, now.cursor, now.area, now.others);
  if (place === null) {
    return;
  }
  await electronApp.evaluate(({ BrowserWindow }, { x, y }) => {
    BrowserWindow.getAllWindows().find((candidate) => candidate.webContents.getURL().startsWith('app://'))?.setPosition(x, y);
  }, place);
}

/**
 * Reloads the main window and waits until start-up is done again: before that the restored session can still replace
 * what a test opens (`fidelity-workspace-settings` lost its Settings tab to the late restore, 2026-12-21). Use this,
 * never a bare `page.reload()`, in a spec of the desk.
 */
export async function reloadApp(page: Page): Promise<void> {
  await page.reload();
  await waitForStartup(page);
}

/** After `page.reload()`: waits until the restored session and the daily note are back, like the fixture does at launch. */
export async function waitForStartup(page: Page): Promise<void> {
  await page.waitForFunction(() => document.documentElement.dataset['startup'] === 'ready', undefined, { timeout: 60_000 }).catch((error: unknown) => {
    throw new Error(`the app never finished start-up after the reload (no data-startup="ready" on <html>): ${String(error)}`);
  });
  await page.waitForTimeout(150);
}

/**
 * Re-reads the vaults from disk: the vault row's context menu (the Files header has no Refresh
 * since board 9a). Under a workspace the main folder has no row (req-605): its menu is on the
 * panel head's right-click.
 */
export async function refreshFiles(page: Page): Promise<void> {
  const head = page.locator('app-panel-frame', { has: page.locator('app-files-panel') }).first().locator('.head').first();
  await expect(page.locator('app-files-panel .tree-scroll')).toBeAttached({ timeout: 30_000 });
  const headless = await page.locator('app-files-panel .tree-scroll.headless').count();
  if (headless > 0) {
    await head.click({ button: 'right' });
    await page.locator('app-panel-frame .ctx-menu button', { hasText: /^Refresh$/ }).click();
    return;
  }
  await page.locator('app-files-panel .vault-row').first().click({ button: 'right' });
  await page.locator('app-files-panel .ctx-menu button', { hasText: /^Refresh$/ }).click();
}
