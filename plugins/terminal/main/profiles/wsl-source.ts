import path from 'node:path';
import type { DetectionHost } from './detection-host';
import type { FoundProfile } from './resolved-profile';

const LXSS_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Lxss';

/** Distributions Windows Terminal leaves out too: Docker Desktop's own. */
function wanted(name: string): boolean {
  return name !== '' && !/^docker-desktop/i.test(name);
}

/**
 * `reg query <Lxss> /s` → the distribution names, the default first. The
 * output is blocks of a key line and `name  REG_TYPE  value` lines.
 */
export function parseLxssQuery(output: string): string[] {
  let defaultGuid = '';
  const byGuid = new Map<string, string>();
  let current = '';
  for (const raw of output.split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (/^HKEY_/i.test(line)) {
      current = /\\(\{[^}]+\})$/.exec(line)?.[1] ?? '';
      continue;
    }
    const value = /^\s+(\S+)\s+REG_\w+\s+(.*)$/.exec(line);
    if (value === null) {
      continue;
    }
    const [, name, data] = value;
    if (current === '' && name === 'DefaultDistribution') {
      defaultGuid = data!.trim();
    } else if (current !== '' && name === 'DistributionName') {
      byGuid.set(current, data!.trim());
    }
  }
  const names = [...byGuid.entries()].sort(([a], [b]) => Number(b === defaultGuid) - Number(a === defaultGuid)).map(([, name]) => name);
  return names.filter(wanted);
}

/** `wsl.exe -l -q` answers in UTF-16LE: one name per line, BOM and NULs aside. */
export function parseWslList(output: Buffer): string[] {
  const text = output.toString('utf16le').replace(/^\uFEFF/, '').replace(/\u0000/g, '');
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(wanted);
}

/**
 * WSL the way Windows Terminal's `Windows.Terminal.Wsl` generator finds it: the distributions under `HKCU\…\Lxss`, `wsl.exe -l -q` as
 * the fallback. One profile per distribution, `wsl.exe -d <name>`; WSL
 * translates the pane's Windows folder to `/mnt/…` itself.
 */
export async function wslProfiles(host: DetectionHost): Promise<readonly FoundProfile[]> {
  const system32 = path.win32.join(host.env['SystemRoot'] ?? host.env['SYSTEMROOT'] ?? 'C:\\Windows', 'System32');
  const wsl = path.win32.join(system32, 'wsl.exe');
  if (!host.exists(wsl)) {
    return [];
  }
  const reg = await host.run(path.win32.join(system32, 'reg.exe'), ['query', LXSS_KEY, '/s']);
  let names = reg === null ? [] : parseLxssQuery(reg.toString('utf8'));
  if (names.length === 0) {
    const listed = await host.run(wsl, ['-l', '-q']);
    names = listed === null ? [] : parseWslList(listed);
  }
  return [...new Set(names)].map((name) => ({
    id: `wsl:${name}`,
    name,
    kind: 'wsl' as const,
    source: 'wsl' as const,
    file: wsl,
    args: ['-d', name],
  }));
}
