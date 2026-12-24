import { ipcMain } from 'electron';
import { IPC_CHANNELS, type LiveAction, type LiveBuildsStatus } from '../../shared/ipc-api';
import type { LiveBuilds } from '../live/live-builds';

/** A build id as the launcher writes it: hex, 7 to 40 characters. */
const SHA = /^[0-9a-f]{7,40}$/;
const REASON_MAX = 2_000;

/** The renderer's action, checked: an unknown shape is refused, never passed to the launcher. */
export function liveActionOf(raw: unknown): LiveAction | null {
  if (raw === null || typeof raw !== 'object') {
    return null;
  }
  const value = raw as { kind?: unknown; build?: unknown; reason?: unknown };
  switch (value.kind) {
    case 'try':
      return typeof value.build === 'string' && SHA.test(value.build) ? { kind: 'try', build: value.build } : null;
    case 'reject':
      return { kind: 'reject', reason: typeof value.reason === 'string' ? value.reason.slice(0, REASON_MAX) : '' };
    case 'accept':
    case 'back':
    case 'clear':
    case 'dismiss':
      return { kind: value.kind };
    default:
      return null;
  }
}

/** Live builds IPC (req-1012): thin handlers over {@link LiveBuilds}. */
export function registerLiveHandlers(live: LiveBuilds): void {
  ipcMain.handle(IPC_CHANNELS.liveGetStatus, (_event, fresh: unknown): Promise<LiveBuildsStatus | null> => live.status(fresh === true));
  ipcMain.handle(IPC_CHANNELS.liveRunAction, (_event, raw: unknown) => {
    const action = liveActionOf(raw);
    return action === null ? { ok: false, error: 'not-offered' } : live.run(action);
  });
}
