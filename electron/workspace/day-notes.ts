import { DEFAULT_TEMPLATES_CONFIG } from '../../shared/app-config';
import { DEFAULT_DAILY_DIR, dayNoteInstead } from '../../shared/daily';
import type { DeviceNoteFolders, WorkspaceView } from '../../shared/ipc/workspace';
import type { DailyNotePlace, DailyNotesHome } from '../daily-note';

/** The main folder of a workspace with its folder for daily notes: its own file names it, else this device. */
function dailyOf(view: WorkspaceView, device: DeviceNoteFolders | undefined): DailyNotesHome | null {
  const main = view.sources[0];
  const { daily, templates } = view.noteFolders;
  return main === undefined
    ? null
    : { vaultId: main.vaultId, root: main.path, daily: daily ?? device?.daily ?? DEFAULT_DAILY_DIR, templates: templates ?? device?.templates ?? DEFAULT_TEMPLATES_CONFIG.dir };
}

/** Where the notes folder takes daily notes (ADR-0149). Null = none is chosen. */
export function notesHomeOf(views: readonly WorkspaceView[], device: DeviceNoteFolders | undefined): DailyNotesHome | null {
  const notes = views.find((view) => view.notes !== undefined);
  return notes === undefined ? null : dailyOf(notes, device);
}

/** Where a new note of a day goes instead of `path`, which lies in the daily folder of a project; null: it may be made there. */
export function dayNoteElsewhere(views: readonly WorkspaceView[], device: DeviceNoteFolders | undefined, at: DailyNotePlace): DailyNotePlace | null {
  const view = views.find(({ sources }) => sources[0]?.vaultId === at.vaultId);
  const own = view === undefined ? null : dailyOf(view, device);
  const home = notesHomeOf(views, device);
  return own === null || home === null ? null : dayNoteInstead(at.path, { vaultId: own.vaultId, dir: own.daily }, { vaultId: home.vaultId, dir: home.daily });
}
