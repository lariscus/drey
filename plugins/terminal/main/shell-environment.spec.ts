import { describe, expect, it } from 'vitest';
import { builtinProfiles } from './profiles/builtin-source';
import { shellEnvironment } from './shell-environment';

describe('shellEnvironment', () => {
  it("keeps the owner's variables and drops Drey's own", () => {
    const env = shellEnvironment({
      Path: 'C:\\Windows',
      USERPROFILE: 'C:\\Users\\me',
      ELECTRON_RUN_AS_NODE: '1',
      electron_no_asar: '1',
      DREY_RENDERER_URL: 'http://localhost:4200',
      Drey_Extra_Plugin_Dir: 'C:\\x',
      // req-1012: a Drey started from the terminal is never one of the owner's live builds.
      DREY_LIVE_HOME: 'E:\\projects\\Drey-live',
      DREY_LIVE_BUILD: 'aaaaaaaaa',
      DREY_LIVE_TRIAL: 'aaaaaaaaa',
      EMPTY: undefined,
    });
    expect(env).toEqual({ Path: 'C:\\Windows', USERPROFILE: 'C:\\Users\\me' });
  });

  it('finds programs in the current folder as without Drey, unless the owner has switched that off', () => {
    expect(shellEnvironment({ NoDefaultCurrentDirectoryInExePath: 'drey' })).toEqual({});
    expect(shellEnvironment({ NODEFAULTCURRENTDIRECTORYINEXEPATH: '1' })).toEqual({ NODEFAULTCURRENTDIRECTORYINEXEPATH: '1' });
  });
});

describe('builtinProfiles', () => {
  it('names Windows PowerShell and cmd from the system folder, never from PATH', () => {
    const profiles = builtinProfiles({ SystemRoot: 'D:\\Win', ComSpec: 'D:\\Win\\System32\\cmd.exe', PATH: 'C:\\evil' }, 'win32');
    expect(profiles.map((p) => p.id)).toEqual(['windows-powershell', 'cmd']);
    expect(profiles[0].file).toBe('D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    expect(profiles[1].file).toBe('D:\\Win\\System32\\cmd.exe');
    expect(profiles.every((p) => p.source === 'builtin')).toBe(true);
  });

  it('falls back to the login shell elsewhere', () => {
    expect(builtinProfiles({ SHELL: '/bin/zsh' }, 'darwin')[0]).toMatchObject({ file: '/bin/zsh', name: 'zsh' });
  });
});
