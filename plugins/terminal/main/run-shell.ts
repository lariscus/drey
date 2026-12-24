import type { ResolvedProfile } from './profiles/resolved-profile';

/** What a command run starts: the shell and its arguments. */
export interface RunShell {
  readonly file: string;
  readonly args: readonly string[];
}

/**
 * The PowerShell script a command runs in (req-988): the command as the owner saw it, then the exit
 * code it left — a native program's own code, 1 when a cmdlet failed, else 0 — so Done and Failed are true.
 */
export function powerShellScript(command: string): string {
  return ['$global:LASTEXITCODE = 0', command, '$ok = $?', 'if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }', 'if (-not $ok) { exit 1 }', 'exit 0'].join('\n');
}

/**
 * The shell a command runs in, as the Terminal runs a shell: on Windows the PowerShell the profiles found (pwsh
 * before Windows PowerShell), given the script as `-EncodedCommand` so no quoting of the command line can change
 * what runs; elsewhere `$SHELL -c` (else `/bin/sh`).
 */
export function runShellOf(command: string, profiles: readonly ResolvedProfile[], platform: NodeJS.Platform, shell: string | undefined): RunShell {
  if (platform !== 'win32') {
    return { file: shell !== undefined && shell !== '' ? shell : '/bin/sh', args: ['-c', command] };
  }
  const found = profiles.find((entry) => entry.profile.kind === 'pwsh') ?? profiles.find((entry) => entry.profile.kind === 'powershell');
  const encoded = Buffer.from(powerShellScript(command), 'utf16le').toString('base64');
  return { file: found?.file ?? 'powershell.exe', args: ['-NoLogo', '-EncodedCommand', encoded] };
}
