import { describe, expect, it } from 'vitest';
import type { ResolvedProfile } from './profiles/resolved-profile';
import { readyLaunch } from './ready-signal';

const profile = (file: string, args: readonly string[] = [], source = 'builtin'): ResolvedProfile => ({ file, args, profile: { source } }) as unknown as ResolvedProfile;
const launch = (file: string, args?: readonly string[], source?: string, env: Record<string, string> = {}) => readyLaunch(profile(file, args, source), env, 'n1');

describe('what says that a shell is ready', () => {
  it("adds the mark to the owner's own prompt of cmd", () => {
    expect(launch('C:\\Windows\\System32\\cmd.exe', ['/k', 'dev.bat'], undefined, { Prompt: '$G' })).toEqual({
      args: ['/k', 'dev.bat'],
      env: { Prompt: '$G$E]7337;n1$E\\' },
      signal: '\x1b]7337;n1',
    });
  });

  it('marks the first prompt of PowerShell, after what the profile itself runs', () => {
    const plain = launch('C:\\x\\pwsh.exe', ['-NoLogo']);
    expect(plain?.args.slice(0, 3)).toEqual(['-NoLogo', '-NoExit', '-Command']);
    expect(plain?.args[3]).toContain("']7337;n1'");
    expect(launch('powershell.exe', ['-NoExit', '-Command', '&{Enter-VsDevShell 1}'])?.args[2]).toMatch(/^&\{Enter-VsDevShell 1\}\n\$global:DreyPrompt/);
  });

  it.each([
    ['C:\\Git\\bin\\bash.exe', ['-i', '-l'], 'git'],
    ['/bin/zsh', ['-l'], 'builtin'],
    ['C:\\Windows\\System32\\wsl.exe', ['-d', 'Ubuntu'], 'wsl'],
  ])('listens for the line editor of %s', (file, args, source) => {
    expect(launch(file, args, source)).toMatchObject({ args, signal: '\x1b[?2004h' });
  });

  it.each([
    ['python.exe', []],
    ['ssh.exe', ['host']],
    ['/bin/sh', ['-l']],
    ['bash', ['-c', 'python3']],
    ['bash', ['--rcfile', 'x']],
    ['pwsh.exe', ['-File', 'x.ps1']],
    ['pwsh.exe', ['-Command', 'python']],
    ['pwsh.exe', ['-NoExit', '-WorkingDirectory', 'C:\\']],
  ])('has none for %s %j', (file, args) => {
    expect(launch(file, args)).toBeNull();
  });
});
