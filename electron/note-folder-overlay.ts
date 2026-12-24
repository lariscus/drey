import type { AppConfig } from '../shared/ipc-api';
import type { WorkspaceView } from '../shared/ipc/workspace';

/** The active workspace's note folders (req-600); null on a device without workspaces. */
export type NoteFolderOverlay = WorkspaceView['noteFolders'] | null;

/**
 * The config every reader sees (req-600): the device's settings with the
 * active workspace's `daily:`, `templates:` and `prompts:` laid over them. A
 * key the workspace leaves out keeps the device's value, so an existing
 * setup reads exactly what it read before.
 */
export function overlayNoteFolders(device: AppConfig, folders: NoteFolderOverlay): AppConfig {
  if (folders === null || (folders.daily === undefined && folders.templates === undefined && folders.prompts === undefined)) {
    return device;
  }
  return {
    ...device,
    daily: { ...device.daily, dir: folders.daily ?? device.daily.dir },
    templates: {
      ...device.templates,
      dir: folders.templates ?? device.templates.dir,
      promptsDir: folders.prompts ?? device.templates.promptsDir,
    },
  };
}

/**
 * A whole-config write while a workspace names some folders (req-600): the
 * renderer sends back the overlaid values it was given, and those are the
 * workspace's, not the device's — so the device keeps its own value for every
 * folder the workspace names. A folder the workspace leaves out is written.
 */
export function keepDeviceFolders(next: AppConfig, device: AppConfig, folders: NoteFolderOverlay): AppConfig {
  if (folders === null) {
    return next;
  }
  return {
    ...next,
    daily: { ...next.daily, dir: folders.daily !== undefined ? device.daily.dir : next.daily.dir },
    templates: {
      ...next.templates,
      dir: folders.templates !== undefined ? device.templates.dir : next.templates.dir,
      promptsDir: folders.prompts !== undefined ? device.templates.promptsDir : next.templates.promptsDir,
    },
  };
}

/** True when two overlays name the same folders. */
export function sameNoteFolders(a: NoteFolderOverlay, b: NoteFolderOverlay): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return a.daily === b.daily && a.templates === b.templates && a.prompts === b.prompts;
}
