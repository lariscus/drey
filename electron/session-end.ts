import type { BrowserWindow } from 'electron';
import { IPC_CHANNELS } from '../shared/ipc-api';

/**
 * The end of the Windows session (sign-out, shutdown, restart). Nobody is
 * asked about unsaved files then: Electron ends the process right after
 * `session-end`, without `close` and without `before-quit`. So Drey only
 * hurries what it does anyway:
 *
 * - `query-session-end`, when Windows asks every program: the page stores the
 *   text that still waits for its pause in the typing. Harmless when the
 *   sign-out is called off.
 * - `session-end`, the last moment: `finishWrites` puts on disk what has
 *   arrived here. It must be synchronous.
 *
 * The end is never held up. That would put Windows' page about programs that
 * prevent the shutdown in front of the person, for at most a few seconds of
 * typing. Neither event exists outside Windows.
 */
export function watchSessionEnd(window: BrowserWindow, finishWrites: () => void): void {
  window.on('query-session-end', () => window.webContents.send(IPC_CHANNELS.sessionStoreNow));
  window.on('session-end', finishWrites);
}
