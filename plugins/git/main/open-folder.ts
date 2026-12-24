import { stat } from 'node:fs/promises';

/** Shows a folder in the system's file manager; false when there is none at that path or it does not open. */
export async function openFolder(folder: string | undefined): Promise<boolean> {
  if (folder === undefined || !(await stat(folder).then((at) => at.isDirectory(), () => false))) {
    return false;
  }
  // Loaded here: the specs of this plugin run without Electron.
  const { shell } = await import('electron');
  return (await shell.openPath(folder)) === '';
}
