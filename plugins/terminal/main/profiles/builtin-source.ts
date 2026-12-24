import path from 'node:path';
import type { FoundProfile } from './resolved-profile';

/**
 * The built-in profiles: Windows PowerShell and
 * the Command Prompt, from the system folder, never from PATH or a vault.
 * Elsewhere the login shell. Their ids stay those of req-601a, so a restored
 * pane finds them.
 */
export function builtinProfiles(
  env: Readonly<Record<string, string | undefined>> = process.env,
  platform: NodeJS.Platform = process.platform,
): readonly FoundProfile[] {
  if (platform !== 'win32') {
    const shell = env['SHELL'] !== undefined && env['SHELL'] !== '' ? env['SHELL'] : '/bin/sh';
    return [{ id: 'login-shell', name: path.posix.basename(shell), kind: 'custom', source: 'builtin', file: shell, args: ['-l'] }];
  }
  const systemRoot = env['SystemRoot'] ?? env['SYSTEMROOT'] ?? 'C:\\Windows';
  const comSpec = env['ComSpec'] ?? env['COMSPEC'] ?? path.win32.join(systemRoot, 'System32', 'cmd.exe');
  return [
    {
      id: 'windows-powershell',
      name: 'Windows PowerShell',
      kind: 'powershell',
      source: 'builtin',
      file: path.win32.join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
      args: ['-NoLogo'],
    },
    { id: 'cmd', name: 'Command Prompt', kind: 'cmd', source: 'builtin', file: comSpec, args: [] },
  ];
}
