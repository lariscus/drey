/**
 * What Windows has to know of the service window process before it shows a notification of it: its app id with a name
 * and an icon, in the user's part of the registry. Drey's own app id comes with the shortcut the installer makes.
 *
 * The process writes it itself, once a part has news to report: so every user of a shared installation has it, a user
 * without such a part has nothing, and the icon's path is the one of the Drey that runs. The uninstaller takes it away
 * (`build/installer.nsh`, which repeats the three names below).
 */
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { i18n } from '../../shared/i18n';

export const SERVICE_APP_ID = 'de.lariscus.drey.service';
/**
 * Electron registers a class of this id for the clicks on notifications. Without a fixed one it takes a new one at every
 * start, and each would stay in the registry.
 */
export const SERVICE_TOAST_CLASS = '{6025FDB0-E01F-4229-B71D-4F307C2B3DBC}';
/**
 * The name of the process. Electron may make a shortcut of the app's name for the notifications; under this one it is
 * never Drey's.
 */
export const serviceAppName = (): string => i18n.t('service_tray.window_title');

const KEY = `HKCU\\Software\\Classes\\AppUserModelId\\${SERVICE_APP_ID}`;

export type RegistryWriter = (args: readonly string[]) => Promise<unknown>;

export const regExe: RegistryWriter = (args) => promisify(execFile)('reg.exe', [...args], { windowsHide: true });

export async function registerServiceApp(iconPath: string, write: RegistryWriter): Promise<void> {
  await write(['add', KEY, '/v', 'DisplayName', '/t', 'REG_SZ', '/d', serviceAppName(), '/f']);
  await write(['add', KEY, '/v', 'IconUri', '/t', 'REG_SZ', '/d', iconPath, '/f']);
}
