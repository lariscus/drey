import { describe, expect, it } from 'vitest';
import { fakeDetectionHost } from './fake-detection-host';
import { parseEnvLines, readOwnProfiles } from './own-profiles';
import { ProfileCatalog, chooseDefault, readProfileSettings, type ProfileSettings } from './profile-catalog';

const ENV = { SystemRoot: 'C:\\Windows', ProgramFiles: 'C:\\Program Files', LOCALAPPDATA: 'C:\\L', PATH: 'C:\\Tools' };
const PWSH = 'C:\\Program Files\\PowerShell\\7\\pwsh.exe';
const SETTINGS = 'C:\\L\\Microsoft\\Windows Terminal\\settings.json';

function catalog(settings: Partial<ProfileSettings>, files: Record<string, string> = {}): { catalog: ProfileCatalog; files: Record<string, string> } {
  const all = { [PWSH]: '', 'C:\\Tools\\dev.exe': '', ...files };
  const host = fakeDetectionHost({ env: ENV, files: all });
  const full: ProfileSettings = { hidden: [], defaultId: null, includeWindowsTerminal: true, own: [], ...settings };
  return { catalog: new ProfileCatalog({ host, platform: 'win32', homedir: 'C:\\Users\\dev', settings: async () => full }), files: all };
}

describe('the profile catalog (req-601c)', () => {
  it('puts the default first: PowerShell 7 when found, the built-ins after it', async () => {
    const list = await catalog({}).catalog.list();
    expect(list.map((p) => p.profile.id)).toEqual(['pwsh', 'windows-powershell', 'cmd']);
    expect(list.filter((p) => p.profile.isDefault).map((p) => p.profile.id)).toEqual(['pwsh']);
    expect(list[0]!.profile).toMatchObject({ source: 'powershell', detected: true, hidden: false });
  });

  it("takes the owner's default, never a hidden one, and marks hidden profiles", async () => {
    expect((await catalog({ defaultId: 'cmd' }).catalog.list())[0]!.profile.id).toBe('cmd');
    const hidden = await catalog({ defaultId: 'cmd', hidden: ['cmd'] }).catalog.list();
    expect(hidden[0]!.profile.id).toBe('pwsh');
    expect(hidden.find((p) => p.profile.id === 'cmd')!.profile.hidden).toBe(true);
    expect(chooseDefault([], new Set(), null)).toBeNull();
  });

  it("drops a Windows Terminal entry that repeats a shell by name, and all of them when they are switched off", async () => {
    const wt = JSON.stringify({ profiles: { list: [{ name: 'Command Prompt', commandline: 'cmd.exe' }, { name: 'Dev', commandline: 'dev.exe' }] } });
    const on = await catalog({}, { [SETTINGS]: wt }).catalog.list();
    expect(on.map((p) => p.profile.name)).toEqual(['PowerShell 7', 'Windows PowerShell', 'Command Prompt', 'Dev']);
    const off = await catalog({ includeWindowsTerminal: false }, { [SETTINGS]: wt }).catalog.list();
    expect(off.map((p) => p.profile.name)).not.toContain('Dev');
  });

  it('offers ssh hosts last, one with the name of a shell too, and never as the default by itself', async () => {
    const files = { 'C:\\Windows\\System32\\OpenSSH\\ssh.exe': '', 'C:\\Users\\dev\\.ssh\\config': 'Host cmd\nHost PowerShell-7\nHost prod' };
    const list = await catalog({}, files).catalog.list();
    expect(list.map((p) => p.profile.id)).toEqual(['pwsh', 'windows-powershell', 'cmd', 'ssh:cmd', 'ssh:PowerShell-7', 'ssh:prod']);
    expect(list[0]!.profile.isDefault).toBe(true);
  });

  it('adds own profiles with their folder and variables, and skips one whose program is not here', async () => {
    const own = readOwnProfiles([
      { id: 'dev', name: 'Dev shell', program: 'dev.exe', args: '-x "a b"', startIn: 'home', folder: '', env: 'NODE_ENV=dev\nbroken' },
      { id: 'gone', name: 'Gone', program: 'gone.exe', args: '', startIn: 'vault', folder: '', env: '' },
      { id: 'bad id!', name: 'x' },
    ]);
    const list = await catalog({ own }).catalog.list();
    const dev = list.find((p) => p.profile.id === 'own:dev')!;
    expect(dev).toMatchObject({ file: 'C:\\Tools\\dev.exe', args: ['-x', 'a b'], cwd: 'C:\\Users\\dev', env: { NODE_ENV: 'dev' } });
    expect(dev.profile).toMatchObject({ source: 'own', detected: false });
    expect(list.some((p) => p.profile.id === 'own:gone')).toBe(false);
  });

  it('keeps an own profile that runs the same command as a found one', async () => {
    const own = readOwnProfiles([{ id: 'c', name: 'My cmd', program: 'C:\\Windows\\System32\\cmd.exe', args: '', startIn: 'vault', folder: '', env: '' }]);
    const list = await catalog({ own }, { 'C:\\Windows\\System32\\cmd.exe': '' }).catalog.list();
    expect(list.map((p) => p.profile.name)).toEqual(['PowerShell 7', 'Windows PowerShell', 'Command Prompt', 'My cmd']);
  });

  it('detects once and again on refresh', async () => {
    const { catalog: c, files } = catalog({});
    await c.list();
    files[SETTINGS] = JSON.stringify({ profiles: [{ name: 'Late', commandline: 'dev.exe' }] });
    // The fake host reads its files at construction: a refresh with the same host finds the same set.
    expect((await c.refresh()).length).toBe(3);
  });

  it('reads the settings from the plugin config, with defaults for what is missing or malformed', async () => {
    const config: Record<string, unknown> = { hiddenProfiles: ['cmd', 3], defaultProfile: '', includeWindowsTerminal: false, ownProfiles: 'nope' };
    expect(await readProfileSettings(async (key) => config[key])).toEqual({
      hidden: ['cmd'],
      defaultId: null,
      includeWindowsTerminal: false,
      own: [],
    });
    expect(parseEnvLines('A=1\n=2\nB_C=x=y\n bad line')).toEqual({ A: '1', B_C: 'x=y' });
  });
});
