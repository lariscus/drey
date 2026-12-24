import * as fs from 'node:fs';
import { PIA_MAIN_SOURCE, headerUnreadable, parseWorkspace, piaAccessKey, relativeInside, type PiaAccess, type PlacedSource, type WorkspaceDefinition } from '../../packages/workspace/src/index';
import type { WorkspaceView } from '../../shared/ipc/workspace';
import { realPlaces } from './access-lists';
import type { WorkspaceDeviceEntry } from './workspace-config-file';

/**
 * What this device read last of a workspace file, kept in its own config: the folders of the workspace stay closed
 * while the file is out of reach (a drive that is away, a file that is gone), also after a restart and where another
 * workspace holds one of them. Never used while the file can be read, and never written back into it.
 */
export interface LastRead {
  /** The part of the file that closes folders: its sources, `pia:` and `deny:`, and the marks beside them (`foreign:`). No address, no description. */
  readonly text: string;
  /** Where each source lay, by its key in `pia:`, and where the links on the way to it led. */
  readonly places: Readonly<Record<string, Omit<PlacedSource, 'key'>>>;
}

/** The definition as it was read last; null when this device knows none. */
export function rememberedOf(device: WorkspaceDeviceEntry): WorkspaceDefinition | null {
  if (device.lastRead === undefined) {
    return null;
  }
  const { definition, problems } = parseWorkspace(device.lastRead.text, { id: device.id, name: device.name });
  return headerUnreadable(problems) ? null : definition;
}

/** Where a source really lies: as the disk says, or as it said last while the folder is not there. */
export function placesNow(device: WorkspaceDeviceEntry, source: { readonly key: string; readonly path: string }, pia: PiaAccess | undefined): Pick<PlacedSource, 'real' | 'inner'> {
  const last = device.lastRead?.places[source.key];
  if (last === undefined || fs.existsSync(source.path) || relativeInside(last.path, source.path) !== '') {
    return realPlaces(source.key, source.path, pia);
  }
  const { path: _path, ...links } = last;
  return links;
}

/** The keys of a definition that say which folders are closed, in the file's own form (JSON is YAML), so one parser reads both. */
function closingText({ folders, pia, deny, foreign }: WorkspaceDefinition): string {
  const sources = folders.map((folder) => [folder.name, { ...(folder.path === undefined ? {} : { path: folder.path }), ...(folder.readOnly === true ? { readonly: true } : {}) }] as const);
  return `---\n${JSON.stringify({ folders: Object.fromEntries(sources), pia: piaAccessKey(pia), deny: deny ?? [], ...(foreign === undefined ? {} : { foreign }) })}\n---\n`;
}

/** The device entry with what was just read; the same one when nothing changed. */
export function remembering(device: WorkspaceDeviceEntry, definition: WorkspaceDefinition, view: WorkspaceView): WorkspaceDeviceEntry {
  const places = Object.fromEntries(
    view.sources.map((source) => [
      source.kind === 'main' ? PIA_MAIN_SOURCE : source.name,
      { path: source.path, ...(source.real === undefined ? {} : { real: source.real }), ...(source.inner === undefined ? {} : { inner: source.inner }) },
    ]),
  );
  const lastRead: LastRead = { text: closingText(definition), places };
  return JSON.stringify(lastRead) === JSON.stringify(device.lastRead) ? device : { ...device, lastRead };
}

/** Reads the stored form; anything else is nothing remembered. */
export function lastReadOf(raw: unknown): { lastRead?: LastRead } {
  const { text, places } = (raw ?? {}) as Record<string, unknown>;
  if (typeof text !== 'string' || typeof places !== 'object' || places === null) {
    return {};
  }
  const read = Object.entries(places as Record<string, Partial<Record<string, unknown>> | null>).flatMap(([key, place]) => {
    if (typeof place?.['path'] !== 'string') {
      return [];
    }
    const inner = Object.entries((place['inner'] ?? {}) as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === 'string');
    return [[key, { path: place['path'], ...(typeof place['real'] === 'string' ? { real: place['real'] } : {}), ...(inner.length === 0 ? {} : { inner: Object.fromEntries(inner) }) }] as const];
  });
  return { lastRead: { text, places: Object.fromEntries(read) } };
}
