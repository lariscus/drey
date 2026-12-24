import type { ElectronApplication, Page } from '@playwright/test';

/** What the stand-ins keep in the app's main process. */
interface StandIns {
  pressCapture?: () => void;
  clipboardPicture?: string;
}

/**
 * Quick capture without the machine's own key, screen or clipboard. No system-wide key is registered (the owner's Drey
 * may run beside the test): the app hands its key to a stand-in, and `press` calls what it registered. The system's
 * clipping function is a stand-in that puts `clipping` (a PNG in base64) on a stand-in clipboard; null is a cancelled one.
 *
 * Launch with `appConfig: CAPTURE_OFF`, so nothing is registered before the stand-ins are there.
 */
export const CAPTURE_OFF = { keybindings: { capture: null } };

export async function standInForSystem(electronApp: ElectronApplication, page: Page, clipping: string | null): Promise<void> {
  await electronApp.evaluate(({ globalShortcut, shell, clipboard }, picture) => {
    const kept = globalThis as unknown as StandIns;
    Object.assign(globalShortcut, {
      register: (_keys: string, press: () => void) => {
        kept.pressCapture = press;
        return true;
      },
    });
    Object.assign(shell, {
      openExternal: async () => {
        if (picture !== null) kept.clipboardPicture = picture;
      },
    });
    const items = () => (kept.clipboardPicture === undefined ? [] : [{ types: ['image/png'], getType: async () => new Blob([Buffer.from(kept.clipboardPicture!, 'base64')]) }]);
    Object.assign(clipboard, { has: async () => items().length > 0, read: async () => items() });
  }, clipping);
  await page.evaluate(() => window.dreyApi.changeConfig({ fields: { keybindings: { capture: 'Mod+Alt+N' } } }));
}

/** Presses the key: the slip's page, on screen. */
export async function press(electronApp: ElectronApplication): Promise<Page> {
  await electronApp.evaluate(() => (globalThis as unknown as StandIns).pressCapture!());
  const isSlip = (candidate: Page): boolean => candidate.url().startsWith('app://quick-capture/');
  const slip = electronApp.windows().find(isSlip) ?? (await electronApp.waitForEvent('window', { predicate: isSlip }));
  await slip.locator('main').waitFor();
  while (!(await slipShown(electronApp))) {
    await slip.waitForTimeout(20);
  }
  return slip;
}

export function slipShown(electronApp: ElectronApplication): Promise<boolean> {
  return electronApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().some((win) => win.webContents.getURL().startsWith('app://quick-capture/') && win.isVisible() && win.getOpacity() === 1));
}
