import { describe, expect, it } from 'vitest';
import type { ResolvedProfile } from './profiles/resolved-profile';
import { powerShellScript, runShellOf } from './run-shell';

const profile = (kind: 'pwsh' | 'powershell' | 'cmd', file: string): ResolvedProfile =>
  ({ profile: { id: kind, name: kind, kind, detected: true, source: 'builtin', hidden: false, isDefault: false, program: file, args: [] }, file, args: ['-NoExit'] }) as ResolvedProfile;

const decoded = (args: readonly string[]): string => Buffer.from(args[2]!, 'base64').toString('utf16le');

describe('runShellOf (req-988)', () => {
  it('runs a command in pwsh before Windows PowerShell, encoded so no quoting can change it', () => {
    const command = 'dotnet test --filter "Name~Raster" ; echo `"x`"';
    const shell = runShellOf(command, [profile('cmd', 'cmd.exe'), profile('powershell', 'powershell.exe'), profile('pwsh', 'C:\\pwsh\\pwsh.exe')], 'win32', undefined);
    expect(shell.file).toBe('C:\\pwsh\\pwsh.exe');
    expect(shell.args.slice(0, 2)).toEqual(['-NoLogo', '-EncodedCommand']);
    expect(decoded(shell.args)).toBe(powerShellScript(command));
    expect(decoded(shell.args)).toContain(`\n${command}\n`);
  });

  it('falls back to Windows PowerShell by name', () => {
    expect(runShellOf('npm test', [], 'win32', undefined).file).toBe('powershell.exe');
  });

  it('hands the command to the login shell elsewhere', () => {
    expect(runShellOf('npm test', [], 'linux', '/bin/zsh')).toEqual({ file: '/bin/zsh', args: ['-c', 'npm test'] });
    expect(runShellOf('npm test', [], 'darwin', undefined)).toEqual({ file: '/bin/sh', args: ['-c', 'npm test'] });
  });
});

describe('powerShellScript', () => {
  it('ends with the exit code the command left', () => {
    expect(powerShellScript('npm test')).toBe('$global:LASTEXITCODE = 0\nnpm test\n$ok = $?\nif ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }\nif (-not $ok) { exit 1 }\nexit 0');
  });
});
