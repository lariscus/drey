import * as path from 'node:path';

/** The shells of the system the suite runs on, and the few lines its terminal tests type into them. */
export interface SystemShell {
  /** The plugin's device config: the default does not depend on what the computer has installed. */
  readonly settings: Readonly<Record<string, unknown>>;
  /** The names in the picker: the default, and another one. */
  readonly first: string;
  readonly other: string;
  /** One that Drey found, so that it can be hidden. */
  readonly found: string;
  /** What an own profile can start. */
  readonly program: string;
  /** What the first tab may be called: the profile, or the title the shell sets. */
  readonly label: RegExp;
  readonly write: (file: string) => string;
  readonly title: (text: string) => string;
  /** Runs for a minute. */
  readonly wait: string;
  /** Clears the screen, and prints `step 1` to `step 600`, one each second. */
  readonly steps: string;
}

const WINDOWS: SystemShell = {
  settings: { defaultProfile: 'windows-powershell' },
  first: 'Windows PowerShell',
  other: 'Command Prompt',
  found: 'Command Prompt',
  program: 'cmd.exe',
  label: /PowerShell|cmd|drey/i,
  write: (file) => `Set-Content -Path ${file} -Value ok`,
  title: (text) => `$host.ui.RawUI.WindowTitle = '${text}'`,
  wait: 'ping -n 60 127.0.0.1',
  steps: "Clear-Host; cmd /c 'for /L %i in (1,1,600) do @(echo step %i& ping -n 2 127.0.0.1 >nul)'",
};

/** Drey finds the login shell alone there. The second profile is an own one. */
const login = path.basename(process.env['SHELL'] ?? 'sh');
const LINUX: SystemShell = {
  settings: { defaultProfile: 'login-shell', ownProfiles: [{ id: 'plain', name: 'Plain shell', program: '/bin/sh', args: '', startIn: 'vault', folder: '', env: '' }] },
  first: login,
  other: 'Plain shell',
  found: login,
  program: '/bin/sh',
  label: /\S/,
  write: (file) => `echo ok > ${file}`,
  title: (text) => `printf '\\033]0;${text}\\007'`,
  wait: 'sleep 60',
  steps: 'clear; i=0; while [ $i -lt 600 ]; do i=$((i+1)); echo step $i; sleep 1; done',
};

export const SHELL: SystemShell = process.platform === 'win32' ? WINDOWS : LINUX;
