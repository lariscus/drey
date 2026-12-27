import * as os from 'node:os';
import path from 'node:path';

/**
 * Where Drey keeps what it fetched for this computer: a folder of the machine and not of the roaming profile, as it is
 * large. `build/installer.nsh` names what lies in the Windows one, to remove it with Drey.
 */
export function machineFolder(env: NodeJS.ProcessEnv, platform: string = process.platform, home: string = os.homedir()): string {
  return platform === 'win32'
    ? path.join(env['LOCALAPPDATA'] || path.join(home, 'AppData', 'Local'), 'Drey')
    : path.join(env['XDG_DATA_HOME'] || path.join(home, '.local', 'share'), 'drey');
}
