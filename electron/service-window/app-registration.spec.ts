import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { isInstalled, registerServiceApp, SERVICE_APP_ID, SERVICE_TOAST_CLASS, serviceAppName } from './app-registration';

describe('what Windows knows of the service window process', () => {
  it('is its own app id with a name and an icon, for this user only', async () => {
    const written: (readonly string[])[] = [];
    await registerServiceApp('C:/Program Files/Drey/resources/icon.png', async (args) => written.push(args));
    const key = `HKCU\\Software\\Classes\\AppUserModelId\\${SERVICE_APP_ID}`;
    expect(written).toEqual([
      ['add', key, '/v', 'DisplayName', '/t', 'REG_SZ', '/d', 'Drey Service', '/f'],
      ['add', key, '/v', 'IconUri', '/t', 'REG_SZ', '/d', 'C:/Program Files/Drey/resources/icon.png', '/f'],
    ]);
  });

  it('is only for a program with its uninstaller beside it', () => {
    const files = [path.join('C:/Drey', 'Uninstall drey.exe')];
    expect(isInstalled('C:/Drey/drey.exe', (file) => files.includes(file))).toBe(true);
    expect(isInstalled('C:/build/win-unpacked/drey.exe', (file) => files.includes(file))).toBe(false);
  });

  it('is gone after an uninstall, and stays at an update', () => {
    const script = readFileSync(path.join(__dirname, '..', '..', 'build', 'installer.nsh'), 'utf8');
    const uninstall = /!macro customUnInstall\r?\n\s*\$\{ifNot\} \$\{isUpdated\}([\s\S]*?)\$\{endIf\}\r?\n!macroend/.exec(script)?.[1] ?? '';
    expect(uninstall).toContain(`DeleteRegKey HKCU "Software\\Classes\\AppUserModelId\\${SERVICE_APP_ID}"`);
    expect(uninstall).toContain(`DeleteRegKey HKCU "Software\\Classes\\CLSID\\${SERVICE_TOAST_CLASS}"`);
    expect(uninstall).toContain(`\\Programs\\${serviceAppName()}.lnk"`);
  });
});
