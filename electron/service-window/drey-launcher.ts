/**
 * *Open Drey* from the tray and the window (req-165): Drey's own binary,
 * detached, with what a clicked notification opens as its last argument. A running Drey takes it over through its single-instance lock
 * and comes to the front; otherwise Drey starts.
 */
import { spawn } from 'node:child_process';
import { openArgument, type ServiceOpenTarget } from '../../shared/service-open';

/** The command: a dev checkout's bare electron needs the app folder, a packaged Drey.exe runs its own. */
export function dreyCommand(execPath: string, appPath: string, target?: ServiceOpenTarget): { readonly command: string; readonly args: readonly string[] } {
  const bare = /^electron(\.exe)?$/i.test(execPath.split(/[\\/]/).pop() ?? '');
  const open = target === undefined ? null : openArgument(target);
  return { command: execPath, args: [...(bare ? [appPath] : []), ...(open === null ? [] : [open])] };
}

export class DreyLauncher {
  constructor(
    private readonly execPath: string,
    private readonly appPath: string,
  ) {}

  open(target?: ServiceOpenTarget): void {
    const { command, args } = dreyCommand(this.execPath, this.appPath, target);
    const env = { ...process.env };
    delete env['ELECTRON_RUN_AS_NODE'];
    // A running Drey must take it over, not a second instance beside it.
    delete env['DREY_MULTI_INSTANCE'];
    const child = spawn(command, [...args], { env, detached: true, stdio: 'ignore' });
    child.on('error', () => undefined);
    child.unref();
  }
}
