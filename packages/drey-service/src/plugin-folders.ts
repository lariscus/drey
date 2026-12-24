import * as path from 'node:path';

/** A checkout's own plugins beside the installed ones, as Drey reads it. */
const EXTRA_FOLDER_ENV = 'DREY_EXTRA_PLUGIN_DIR';

/** The place a path is looked up from; the process's by default. */
export interface FolderPlace {
  readonly home: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly platform?: NodeJS.Platform;
}

/** The folder of the installed plugins below Drey's data folder, as Electron places that one for the app name `drey`. */
export function usualPluginsFolder({ home, env = process.env, platform = process.platform }: FolderPlace): string {
  if (platform === 'win32') {
    return path.join(env['APPDATA'] ?? path.join(home, 'AppData', 'Roaming'), 'drey', 'plugins');
  }
  const base = platform === 'darwin' ? path.join(home, 'Library', 'Application Support') : (env['XDG_CONFIG_HOME'] ?? path.join(home, '.config'));
  return path.join(base, 'drey', 'plugins');
}

/**
 * The folders a plugin's part may come from: Drey's own build and the folders Drey takes its plugins from. `named` is
 * the plugins folder of a Drey whose data lies elsewhere (`--plugins`): it stands in for the usual one.
 */
export function pluginFoldersOf(build: string, named: string | null, place: FolderPlace): readonly string[] {
  const extra = (place.env ?? process.env)[EXTRA_FOLDER_ENV] ?? '';
  return [build, named ?? usualPluginsFolder(place), ...(extra === '' ? [] : [extra])];
}
