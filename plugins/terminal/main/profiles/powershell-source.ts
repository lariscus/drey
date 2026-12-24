import path from 'node:path';
import { resolveExecutable } from './command-line';
import type { DetectionHost } from './detection-host';
import type { FoundProfile } from './resolved-profile';

const win = path.win32;

/** The major version of a `PowerShell\<folder>` name: `7` → 7, `7-preview` → 7; NaN for anything else. */
function majorOf(folder: string): number {
  return Number(/^(\d+)/.exec(folder)?.[1] ?? NaN);
}

/**
 * PowerShell 7 the way Windows Terminal's `Windows.Terminal.PowershellCore`
 * generator finds it: `Program Files\PowerShell\<n>\pwsh.exe`
 * (stable and preview, the highest version of each), then the Store alias,
 * scoop's shim, the dotnet global tool and `pwsh` on PATH. One stable and
 * one preview profile at most, the first place found wins.
 */
export function powershellProfiles(host: DetectionHost): readonly FoundProfile[] {
  const env = host.env;
  const stable: string[] = [];
  const preview: string[] = [];
  for (const root of [env['ProgramFiles'], env['ProgramW6432'], env['ProgramFiles(x86)']]) {
    if (root === undefined || root === '') {
      continue;
    }
    const base = win.join(root, 'PowerShell');
    const folders = host.listDir(base).filter((folder) => majorOf(folder) >= 6).sort((a, b) => majorOf(b) - majorOf(a));
    for (const folder of folders) {
      const file = win.join(base, folder, 'pwsh.exe');
      if (host.exists(file)) {
        (/preview/i.test(folder) ? preview : stable).push(file);
      }
    }
  }
  const local = env['LOCALAPPDATA'] ?? '';
  const home = env['USERPROFILE'] ?? '';
  const others = [
    local !== '' ? win.join(local, 'Microsoft', 'WindowsApps', 'pwsh.exe') : '',
    home !== '' ? win.join(home, 'scoop', 'shims', 'pwsh.exe') : '',
    home !== '' ? win.join(home, '.dotnet', 'tools', 'pwsh.exe') : '',
  ].filter((file) => file !== '' && host.exists(file));
  const onPath = resolveExecutable('pwsh.exe', env, (file) => host.exists(file));
  const stableFile = stable[0] ?? others[0] ?? onPath ?? undefined;
  const found: FoundProfile[] = [];
  if (stableFile !== undefined) {
    found.push({ id: 'pwsh', name: 'PowerShell 7', kind: 'pwsh', source: 'powershell', file: stableFile, args: ['-NoLogo'] });
  }
  if (preview[0] !== undefined) {
    found.push({ id: 'pwsh-preview', name: 'PowerShell 7 Preview', kind: 'pwsh', source: 'powershell', file: preview[0], args: ['-NoLogo'] });
  }
  return found;
}
