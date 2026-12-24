import path from 'node:path';
import type { DetectionHost } from './detection-host';
import type { FoundProfile } from './resolved-profile';

const win = path.win32;

interface VsInstance {
  readonly instanceId: string;
  readonly installationPath: string;
  /** `2022`, `2026`: the name's year, from `catalog.productLineVersion`. */
  readonly year: string;
}

/** `vswhere -all -format json` → the installations; anything malformed is skipped. */
export function parseVswhere(json: string): VsInstance[] {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) {
    return [];
  }
  const out: VsInstance[] = [];
  for (const entry of raw as Array<Record<string, unknown>>) {
    const id = entry['instanceId'];
    const where = entry['installationPath'];
    const catalog = entry['catalog'] as Record<string, unknown> | undefined;
    const year = typeof catalog?.['productLineVersion'] === 'string' ? catalog['productLineVersion'] : '';
    if (typeof id === 'string' && /^[0-9a-f]+$/i.test(id) && typeof where === 'string' && where !== '') {
      out.push({ instanceId: id, installationPath: where, year });
    }
  }
  return out;
}

/**
 * The Visual Studio developer shells the way Windows Terminal's
 * `Windows.Terminal.VisualStudio` generator writes them: per
 * installation a *Developer PowerShell* (the DevShell module, then
 * `Enter-VsDevShell`) and a *Developer Command Prompt* (`VsDevCmd.bat`),
 * each only when its file is there.
 */
export async function visualStudioProfiles(host: DetectionHost): Promise<readonly FoundProfile[]> {
  const x86 = host.env['ProgramFiles(x86)'];
  if (x86 === undefined || x86 === '') {
    return [];
  }
  const vswhere = win.join(x86, 'Microsoft Visual Studio', 'Installer', 'vswhere.exe');
  if (!host.exists(vswhere)) {
    return [];
  }
  const output = await host.run(vswhere, ['-all', '-prerelease', '-format', 'json', '-utf8']);
  if (output === null) {
    return [];
  }
  const system32 = win.join(host.env['SystemRoot'] ?? 'C:\\Windows', 'System32');
  const found: FoundProfile[] = [];
  for (const vs of parseVswhere(output.toString('utf8'))) {
    const suffix = vs.year !== '' ? ` for VS ${vs.year}` : '';
    const tools = win.join(vs.installationPath, 'Common7', 'Tools');
    const dll = win.join(tools, 'Microsoft.VisualStudio.DevShell.dll');
    if (host.exists(dll)) {
      found.push({
        id: `vs:${vs.instanceId}:pwsh`,
        name: `Developer PowerShell${suffix}`,
        kind: 'devshell',
        source: 'visualstudio',
        file: win.join(system32, 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        args: ['-NoLogo', '-NoExit', '-Command', `&{Import-Module "${dll}"; Enter-VsDevShell ${vs.instanceId} -SkipAutomaticLocation}`],
      });
    }
    const bat = win.join(tools, 'VsDevCmd.bat');
    if (host.exists(bat)) {
      found.push({
        id: `vs:${vs.instanceId}:cmd`,
        name: `Developer Command Prompt${suffix}`,
        kind: 'devshell',
        source: 'visualstudio',
        file: win.join(system32, 'cmd.exe'),
        args: ['/k', bat],
      });
    }
  }
  return found;
}
