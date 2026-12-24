import * as fs from 'node:fs';
import * as path from 'node:path';
import { relativeInside, resolveSourcePath } from '../../packages/workspace/src/index';
import type { WorkspaceSourceView, WorkspaceView } from '../../shared/ipc/workspace';
import { folderKey, type WorkspaceConfigFile } from './workspace-config-file';

/** What a device keeps of its folders once one of them lies elsewhere. Nothing here touches the folders themselves. */

export interface FolderTrip {
  readonly from: string;
  readonly to: string;
  /** The folder at `from` is another one, taken for this one before: what lies in it stays there. */
  readonly alone?: true;
}

export interface MovedSources {
  readonly config: WorkspaceConfigFile;
  /** The sources that lie elsewhere now, `[name, folder]` for each workspace's id. */
  readonly sources: ReadonlyMap<string, readonly (readonly [string, string])[]>;
}

/**
 * The config once everything in `from` lies in `to`: the main folders, the paths and the ids follow. An id kept for the
 * new place goes, unless a source lies there already. A source that is found by its place beside a main folder that
 * moves, and does not go along, is kept by its own path, also while it is missing: its id hangs on that. One that was never here has none.
 */
export function configAfterMove(config: WorkspaceConfigFile, views: readonly WorkspaceView[], { from, to, alone }: FolderTrip): MovedSources {
  const now = (folder: string): string | null => {
    const inside = relativeInside(from, folder);
    return inside === null || (alone === true && inside !== '') ? null : path.resolve(to, inside);
  };
  // A source written through a link lies in `from` by its real place.
  const placed = new Map(views.flatMap((view) => view.sources).map((s) => [folderKey(s.path), now(s.path) ?? (s.real === undefined ? null : now(s.real))] as const));
  const nowOf = (folder: string): string | null => placed.get(folderKey(folder)) ?? now(folder);
  const sources = new Map(views.map((view) => [view.id, view.sources.slice(1).flatMap((s) => (nowOf(s.path) === null ? [] : [[s.name, nowOf(s.path)!] as const]))] as const));
  const staying = (id: string): [string, string][] => views.find((view) => view.id === id)?.sources.slice(1).flatMap((s): [string, string][] => (nowOf(s.path) === null && config.ids[folderKey(s.path)] !== undefined ? [[s.name, s.path]] : [])) ?? [];
  const workspaces = config.workspaces.map((w) => {
    const mainFolder = nowOf(w.mainFolder);
    return { ...w, mainFolder: mainFolder ?? w.mainFolder, paths: { ...(mainFolder === null ? {} : Object.fromEntries(staying(w.id))), ...w.paths, ...Object.fromEntries(sources.get(w.id) ?? []) } };
  });
  const taken = new Set(views.flatMap((view) => view.sources).filter((s) => nowOf(s.path) === null).map((s) => folderKey(s.path)));
  const ids = Object.entries(config.ids);
  const moved = ids.flatMap(([key, id]) => (nowOf(key) === null || taken.has(folderKey(nowOf(key)!)) ? [] : [[folderKey(nowOf(key)!), id] as const]));
  return { config: { ...config, workspaces, ids: Object.fromEntries([...ids.filter(([key]) => nowOf(key) === null), ...moved]) }, sources };
}

/** A source that seems to have gone along. */
export interface TripBeside extends FolderTrip {
  readonly source: WorkspaceSourceView;
}

/**
 * Sources that may have gone along with a main folder: gone from their old place, on a drive that is there, and a folder
 * lies where the definition says they lie beside it. Whether it is theirs is for the caller to find out.
 */
export function tripsBeside(views: readonly WorkspaceView[], { from, to }: FolderTrip): TripBeside[] {
  return views.flatMap((view) => {
    const inside = relativeInside(from, view.mainFolder);
    const mainFolder = inside === null ? null : path.resolve(to, inside);
    return mainFolder === null
      ? []
      : view.sources
          .slice(1)
          .filter((s) => s.written !== '' && relativeInside(from, s.path) === null && !fs.existsSync(s.path) && fs.existsSync(path.parse(s.path).root))
          .map((source) => ({ source, from: source.path, to: path.resolve(resolveSourcePath(mainFolder, source.written)) }))
          .filter((trip) => folderKey(trip.from) !== folderKey(trip.to) && fs.existsSync(trip.to));
  });
}

/** Where the folder at `folder`, or the one it leads to, is known as a source already; null when it is not. */
export function sourceAt(views: readonly WorkspaceView[], folder: string): string | null {
  const known = views.flatMap((view) => view.sources).filter((source) => fs.existsSync(source.path));
  const real = realOf(folder);
  return (known.find((source) => folderKey(source.path) === folderKey(folder)) ?? known.find((source) => realOf(source.path) === real))?.path ?? null;
}

function realOf(folder: string): string {
  try {
    return folderKey(fs.realpathSync.native(folder));
  } catch {
    return folderKey(folder);
  }
}
