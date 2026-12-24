import * as fs from 'node:fs';
import { relativeInside } from '../../packages/workspace/src/index';
import type { WorkspaceView } from '../../shared/ipc/workspace';
import type { WorkspaceConfigFile, WorkspaceDeviceEntry } from './workspace-config-file';

/**
 * The notes folder (ADR-0149): one folder that stands beside whichever project is open. It is a workspace of this
 * device like the others, so its marks travel with it; one that is nothing but notes is no project (`notesOnly`).
 */

type NotesKeys = Pick<WorkspaceConfigFile, 'notesWorkspaceId' | 'workspaces'>;

/** What the workspace `id` is to the notes: nothing, only the notes folder, or a project too. */
export function notesOf(config: NotesKeys, id: string): 'only' | 'also' | undefined {
  if (config.notesWorkspaceId !== id) {
    return undefined;
  }
  return config.workspaces.find((entry) => entry.id === id)?.notesOnly === true ? 'only' : 'also';
}

/** The workspaces that are projects: what is shown in the rail, and what can be open. */
export const projectsOf = (config: NotesKeys): readonly WorkspaceDeviceEntry[] => config.workspaces.filter(({ id }) => notesOf(config, id) !== 'only');

/** The keys of the file that name the notes folder; a workspace that is not listed names none. */
export function readNotesKey(raw: unknown, workspaces: readonly WorkspaceDeviceEntry[]): { notesWorkspaceId?: string } {
  return typeof raw === 'string' && workspaces.some(({ id }) => id === raw) ? { notesWorkspaceId: raw } : {};
}

/** The project to open: the one asked for, else the first; none is open when there is only the notes folder. */
export function openProject(config: NotesKeys, wanted: string | null): string | null {
  const projects = projectsOf(config);
  return (projects.find(({ id }) => id === wanted) ?? projects[0])?.id ?? null;
}

const withoutFlag = ({ notesOnly: _only, ...entry }: WorkspaceDeviceEntry): WorkspaceDeviceEntry => entry;

/** No notes folder: an entry that was nothing else goes, a project stays. */
export function withoutNotes(config: WorkspaceConfigFile): WorkspaceConfigFile {
  const { notesWorkspaceId: _was, ...rest } = config;
  return { ...rest, workspaces: projectsOf(config) };
}

/** `entry` is the notes folder from now on: a workspace of the list as it stands there, or one that is only that. */
export function withNotes(config: WorkspaceConfigFile, entry: WorkspaceDeviceEntry): WorkspaceConfigFile {
  const cleared = withoutNotes(config);
  const listed = cleared.workspaces.some(({ id }) => id === entry.id);
  return { ...cleared, workspaces: listed ? cleared.workspaces : [...cleared.workspaces, { ...entry, notesOnly: true }], notesWorkspaceId: entry.id };
}

/** The notes folder opened as a workspace: a project too from now on. */
export const asProject = (config: WorkspaceConfigFile, id: string): WorkspaceConfigFile => ({ ...config, workspaces: config.workspaces.map((entry) => (entry.id === id ? withoutFlag(entry) : entry)) });

/** The list without the project `id`; one that is the notes folder too stays that. */
export function withoutProject(config: WorkspaceConfigFile, id: string): WorkspaceConfigFile {
  const workspaces =
    notesOf(config, id) === undefined ? config.workspaces.filter((entry) => entry.id !== id) : config.workspaces.map((entry) => (entry.id === id ? { ...entry, notesOnly: true as const } : entry));
  const next = { ...config, workspaces };
  return { ...next, activeWorkspaceId: openProject(next, config.activeWorkspaceId) };
}

/** Why `folder` cannot be the notes folder: notes are written in it. Null when it can. */
export function notesFolderRefusal(folder: string, views: readonly WorkspaceView[]): string | null {
  if (!fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()) {
    return 'This folder does not exist.';
  }
  for (const view of views) {
    const closed = view.sources.find((source) => source.readOnly === true && relativeInside(source.path, folder) !== null);
    if (closed !== undefined) {
      return `"${closed.name}" is read only in the workspace "${view.name}", so no notes can be written there.`;
    }
  }
  return null;
}

/** Why `folder` cannot be made read only: it is the notes folder, or holds it. */
export function readOnlyRefusal(folder: string, views: readonly WorkspaceView[]): string | null {
  const notes = views.find((view) => view.notes !== undefined);
  return notes !== undefined && relativeInside(folder, notes.mainFolder) !== null ? `The notes folder ${notes.mainFolder} lies there, so it cannot be read only.` : null;
}
