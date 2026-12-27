import { app, dialog, type BrowserWindow } from 'electron';
import * as path from 'node:path';
import type { LostSecrets } from './app-config';
import { logFileLocation, logLine } from './logger';
import type { BrokenMove } from './staged-moves';
import type { DevelopmentStandIns } from './development-stand-ins';
import type { UnreadableFile } from './unreadable-files';

/**
 * The native dialogs that tell the user something went wrong in the main
 * process: an error nothing caught, and what a start could not read.
 * Each takes the main window to attach to, or null when there is none.
 */

function showMessage(owner: BrowserWindow | null, options: Electron.MessageBoxOptions) {
  const alive = owner !== null && !owner.isDestroyed() ? owner : null;
  return alive ? dialog.showMessageBox(alive, options) : dialog.showMessageBox(options);
}

let mainProcessErrorReported = false;

/**
 * Tells the user once per session that the main process threw an error
 * nothing caught. Registering the `uncaughtException` listener (for the
 * log) switched Electron's own dialog off; without this the app would carry
 * on silently in a state nobody checked.
 */
export function reportMainProcessError(err: Error, owner: BrowserWindow | null): void {
  if (mainProcessErrorReported) {
    return;
  }
  mainProcessErrorReported = true;
  const logFile = logFileLocation();
  const detail =
    'The app may not behave correctly until it is restarted. Save your work and restart Drey.' +
    `\n\n${err.message}` +
    (logFile === null ? '' : `\n\nDetails are in the log file:\n${logFile}`);
  if (!app.isReady()) {
    dialog.showErrorBox('Drey ran into an unexpected error', detail);
    return;
  }
  const shown = showMessage(owner, {
    type: 'error',
    title: 'Drey',
    message: 'Drey ran into an unexpected error',
    detail,
    buttons: ['Quit Drey', 'Keep running'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  void shown.then(({ response }) => {
    if (response === 0) {
      // Through the usual exit path, so unsaved documents are still asked about.
      app.quit();
    }
  });
}

/** One file of the message: its place below the user data folder, and what became of it. */
function unreadableLine(problem: UnreadableFile): string {
  const name = path.relative(app.getPath('userData'), problem.filePath);
  if (problem.leftInPlace) {
    return `${name}: in use or not readable. It was left as it is; restart Drey to use it again. A copy is kept before Drey changes it.`;
  }
  return problem.backupPath === null ? `${name}: could not be kept` : `${name}: kept as ${problem.backupPath}`;
}

/**
 * Tells the user which stored settings files could not be used. Each was
 * kept by its store (`safe-file.ts`, the plugins' settings); Drey runs on
 * defaults for it.
 */
export function reportUnreadableConfigFiles(
  problems: readonly UnreadableFile[],
  owner: BrowserWindow | null,
): void {
  if (problems.length === 0) {
    return;
  }
  for (const problem of problems) {
    logLine(
      `[settings] unreadable ${problem.filePath} (${problem.reason}); ${
        problem.leftInPlace ? 'left in place' : `kept as ${problem.backupPath ?? 'nothing -- it could not be copied'}`
      }`,
    );
  }
  void showMessage(owner, {
    type: 'warning',
    title: 'Drey',
    message:
      problems.length === 1
        ? 'A settings file could not be read'
        : 'Some settings files could not be read',
    detail:
      'Drey uses the defaults instead. Your notes are not affected; a folder that is ' +
      'missing from the Files panel can be added again.\n\n' +
      problems.map(unreadableLine).join('\n'),
    buttons: ['OK'],
    noLink: true,
  });
}

/** Names what a move or rename that broke off had left under a passing name, and whether it has its own again. */
export function reportBrokenMoves(moves: readonly BrokenMove[], owner: BrowserWindow | null): void {
  const lines = moves.map(({ staged, origin, kept }) => (kept === null ? `${origin}: has its name back` : `${origin}: kept as ${staged} (${kept})`));
  for (const line of lines) {
    logLine(`[vault] broken-off move: ${line}`);
  }
  void showMessage(owner, {
    type: 'warning',
    title: 'Drey',
    message: moves.length === 1 ? 'A move or rename broke off' : 'Some moves or renames broke off',
    detail: `Nothing was lost. After a move to another folder of the workspace, look there too: a copy may be in place already.\n\n${lines.join('\n')}`,
    buttons: ['OK'],
    noLink: true,
  });
}

/** Tells the user that plugins of a development folder run in place of the ones Drey ships, and how to end that. */
export function reportDevelopmentStandIns({ folder, names }: DevelopmentStandIns, owner: BrowserWindow | null): void {
  void showMessage(owner, {
    type: 'info',
    title: 'Drey',
    message: names.length === 1 ? 'A built-in plugin is replaced by a development folder' : 'Built-in plugins are replaced by a development folder',
    detail: `${names.join(', ')}\n\nFolder: ${folder}\n\nTo use what Drey ships, remove the environment variable DREY_EXTRA_PLUGIN_DIR and restart Drey.`,
    buttons: ['OK'],
    noLink: true,
  });
}

/** Tells the user that the list of workspaces could not be read: models read nothing until it can be. */
export function reportUnreadWorkspaces(problem: UnreadableFile | undefined, owner: BrowserWindow | null): void {
  if (problem === undefined) {
    return;
  }
  logLine(`[startup] unreadable ${problem.filePath} (${problem.reason}); left in place, every folder is closed to models`);
  void showMessage(owner, {
    type: 'warning',
    title: 'Drey',
    message: 'The list of your workspaces could not be read',
    detail:
      'Your notes are not affected. Drey does not know which folders are Private or Deny, so no model reads any ' +
      `folder until the list can be read again.\n\nRepair this file and Drey reads it by itself, or delete it and restart Drey to start over:\n${problem.filePath}\n\n${problem.reason}`,
    buttons: ['OK'],
    noLink: true,
  });
}

/**
 * Tells the user once which stored keys could not be decrypted at startup
 * -- they are empty now and have to be entered again.
 */
export function reportLostSecrets(lost: LostSecrets | null, owner: BrowserWindow | null): void {
  if (lost === null) {
    return;
  }
  logLine(
    `[startup] ${lost.labels.length} stored secret(s) could not be decrypted${lost.backupPath === null ? '' : `; file kept as ${lost.backupPath}`}`,
  );
  void showMessage(owner, {
    type: 'warning',
    title: 'Drey',
    message:
      lost.labels.length === 1
        ? 'A stored key could not be decrypted'
        : 'Some stored keys could not be decrypted',
    detail:
      'Keys in the settings file are encrypted for this user account on ' +
      'this computer. They are empty now -- enter them again in Settings:\n\n' +
      lost.labels.join('\n') +
      (lost.backupPath === null ? '' : `\n\nThe previous file was kept as ${lost.backupPath}`),
    buttons: ['OK'],
    noLink: true,
  });
}
