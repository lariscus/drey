import { BrowserWindow } from 'electron';
import { CAPTURE_HOST } from '../shared/ipc-api';
import { DESK_HOST } from './pictures';

/** Windows no dialog of Drey belongs to: the slip of quick capture, and the desk nobody sees. */
const APART = [CAPTURE_HOST, DESK_HOST].map((host) => `app://${host}/`);

/**
 * Hands keyboard focus back to the renderer after a native surface closed
 * -- a `dialog.show*` call, or (historically) the renderer's own blocking
 * `confirm()`/`alert()`. Electron on Windows can leave the window painting
 * fine but with no focused webContents: no caret, typed characters dead,
 * mouse still working, an Alt+Tab round trip clears it (electron#41602).
 * Every main-side dialog path calls this as its dialog resolves; a no-op
 * when focus never left.
 */
export function refocusRenderer(win?: BrowserWindow | null): void {
  const target = win ?? BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && (w.isVisible() || w.isMinimized()) && !APART.some((own) => w.webContents.getURL().startsWith(own)));
  if (!target) {
    return;
  }
  if (target.isMinimized()) {
    target.restore();
  }
  target.focus();
  target.webContents.focus();
}
