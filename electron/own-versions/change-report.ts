import { onlyUnreadable } from './version-files';
import type { VersionsHome } from './versions-home';

/** Tells the helper of the last change that this Drey is up. Without a change nothing is written. */
export async function writeReport(home: VersionsHome, now: Date): Promise<void> {
  const state = await home.state().catch(onlyUnreadable);
  const noted = state === false || state === null ? null : state.unreported;
  const change = (await home.waitedFor()) ?? noted; // the change itself is still there when the notes could not be written
  if (change === null) {
    return;
  }
  await home.disk.write(home.reportOf(change), JSON.stringify({ format: 1, pid: process.pid, at: now.toISOString() }));
  if (state !== false && state !== null && noted !== null) {
    await home.saveState({ ...state, unreported: null });
  }
}
