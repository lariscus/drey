import { realpathSync } from 'node:fs';
import * as path from 'node:path';
import { AppImageUpdater, DebUpdater } from 'electron-updater';

/**
 * Whether this process runs from its own AppImage. `APPIMAGE` alone proves nothing: a program started from
 * inside another AppImage inherits that one's variables, and an update would replace that program's file.
 */
export function runsFromAppImage(env: NodeJS.ProcessEnv = process.env, execPath: string = process.execPath, real: (p: string) => string = realOrSame): boolean {
  const { APPIMAGE: file, APPDIR: mount } = env;
  if (file === undefined || file === '' || mount === undefined || mount === '') {
    return false;
  }
  const rel = path.posix.relative(real(mount), real(execPath));
  return rel !== '' && rel !== '..' && !rel.startsWith('../');
}

function realOrSame(p: string): string {
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
}

/**
 * The updater of a Linux install. `AppImageUpdater` answers no check at all outside an AppImage; for a .deb
 * `DebUpdater` reads the same `latest-linux.yml`, and the service's notify-only mode never lets it download.
 */
export function linuxUpdaterClass(appImage: boolean = runsFromAppImage()): typeof AppImageUpdater | typeof DebUpdater {
  return appImage ? AppImageUpdater : DebUpdater;
}
