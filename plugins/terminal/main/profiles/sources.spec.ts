import { describe, expect, it } from 'vitest';
import { fakeDetectionHost } from './fake-detection-host';
import { powershellProfiles } from './powershell-source';
import { parseVswhere, visualStudioProfiles } from './visual-studio-source';
import { fragmentProfiles, gitBashProfile, parseJsonc, windowsTerminalProfiles, wtEntries } from './windows-terminal-source';
import { parseLxssQuery, parseWslList, wslProfiles } from './wsl-source';

const ENV = {
  SystemRoot: 'C:\\Windows',
  ProgramFiles: 'C:\\Program Files',
  'ProgramFiles(x86)': 'C:\\Program Files (x86)',
  ProgramData: 'C:\\ProgramData',
  LOCALAPPDATA: 'C:\\Users\\dev\\AppData\\Local',
  USERPROFILE: 'C:\\Users\\dev',
  PATH: 'C:\\Windows\\System32',
};

describe('PowerShell 7 (Windows.Terminal.PowershellCore)', () => {
  it('takes the highest stable and preview under Program Files', () => {
    const host = fakeDetectionHost({
      env: ENV,
      files: {
        'C:\\Program Files\\PowerShell\\6\\pwsh.exe': '',
        'C:\\Program Files\\PowerShell\\7\\pwsh.exe': '',
        'C:\\Program Files\\PowerShell\\7-preview\\pwsh.exe': '',
      },
    });
    expect(powershellProfiles(host).map((p) => [p.id, p.name, p.file])).toEqual([
      ['pwsh', 'PowerShell 7', 'C:\\Program Files\\PowerShell\\7\\pwsh.exe'],
      ['pwsh-preview', 'PowerShell 7 Preview', 'C:\\Program Files\\PowerShell\\7-preview\\pwsh.exe'],
    ]);
  });

  it('falls back to the Store alias, and finds nothing on a machine without it', () => {
    const alias = 'C:\\Users\\dev\\AppData\\Local\\Microsoft\\WindowsApps\\pwsh.exe';
    expect(powershellProfiles(fakeDetectionHost({ env: ENV, files: { [alias]: '' } }))[0]?.file).toBe(alias);
    expect(powershellProfiles(fakeDetectionHost({ env: ENV }))).toEqual([]);
  });
});

describe('WSL (Windows.Terminal.Wsl)', () => {
  const REG = [
    'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Lxss',
    '    DefaultDistribution    REG_SZ    {bbb}',
    '',
    'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Lxss\\{aaa}',
    '    DistributionName    REG_SZ    Debian',
    '',
    'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Lxss\\{bbb}',
    '    DistributionName    REG_SZ    Ubuntu-24.04',
    '',
    'HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Lxss\\{ccc}',
    '    DistributionName    REG_SZ    docker-desktop',
  ].join('\r\n');

  it('reads the distributions from the registry, the default first, Docker Desktop left out', () => {
    expect(parseLxssQuery(REG)).toEqual(['Ubuntu-24.04', 'Debian']);
  });

  it('reads wsl -l -q in UTF-16LE with its BOM', () => {
    expect(parseWslList(Buffer.from('\uFEFFUbuntu\r\nDebian\r\n', 'utf16le'))).toEqual(['Ubuntu', 'Debian']);
  });

  it('makes one profile per distribution, wsl -l -q when the registry says nothing', async () => {
    const wsl = 'C:\\Windows\\System32\\wsl.exe';
    const host = fakeDetectionHost({ env: ENV, files: { [wsl]: '' }, runs: { [wsl]: Buffer.from('Arch\r\n', 'utf16le') } });
    expect(await wslProfiles(host)).toEqual([{ id: 'wsl:Arch', name: 'Arch', kind: 'wsl', source: 'wsl', file: wsl, args: ['-d', 'Arch'] }]);
    expect(await wslProfiles(fakeDetectionHost({ env: ENV }))).toEqual([]);
  });
});

describe('Visual Studio (Windows.Terminal.VisualStudio)', () => {
  const VS = 'C:\\VS\\2026';
  const VSWHERE = 'C:\\Program Files (x86)\\Microsoft Visual Studio\\Installer\\vswhere.exe';
  const JSON_OUT = JSON.stringify([{ instanceId: '4f1a', installationPath: VS, catalog: { productLineVersion: '2026' } }, { bad: true }]);

  it('reads vswhere and skips malformed entries', () => {
    expect(parseVswhere(JSON_OUT)).toEqual([{ instanceId: '4f1a', installationPath: VS, year: '2026' }]);
    expect(parseVswhere('not json')).toEqual([]);
  });

  it('writes a Developer PowerShell and a Developer Command Prompt per installation', async () => {
    const host = fakeDetectionHost({
      env: ENV,
      files: {
        [VSWHERE]: '',
        [`${VS}\\Common7\\Tools\\Microsoft.VisualStudio.DevShell.dll`]: '',
        [`${VS}\\Common7\\Tools\\VsDevCmd.bat`]: '',
      },
      runs: { [VSWHERE]: JSON_OUT },
    });
    const found = await visualStudioProfiles(host);
    expect(found.map((p) => p.name)).toEqual(['Developer PowerShell for VS 2026', 'Developer Command Prompt for VS 2026']);
    expect(found[0]!.args.at(-1)).toContain('Enter-VsDevShell 4f1a -SkipAutomaticLocation');
    expect(found[1]!.args).toEqual(['/k', `${VS}\\Common7\\Tools\\VsDevCmd.bat`]);
  });
});

describe('fragments and Windows Terminal settings', () => {
  it('parses JSONC: comments, trailing commas, and // inside a string', () => {
    expect(parseJsonc('{ // c\n "a": "x//y", /* b */ "l": [1, 2,], }')).toEqual({ a: 'x//y', l: [1, 2] });
    expect(parseJsonc('{ nope')).toBeNull();
  });

  it('keeps runnable entries, drops hidden, updates and (custom only) generated ones', () => {
    const doc = {
      profiles: {
        list: [
          { name: 'Node REPL', commandline: 'node.exe', guid: '{n}' },
          { name: 'Ubuntu', source: 'Windows.Terminal.Wsl', commandline: 'wsl.exe' },
          { name: 'Old', commandline: 'x.exe', hidden: true },
          { updates: '{n}', commandline: 'y.exe', name: 'Patch' },
          { name: 'No command' },
        ],
      },
    };
    expect(wtEntries(doc, true).map((e) => e.name)).toEqual(['Node REPL']);
    expect(wtEntries(doc, false).map((e) => e.name)).toEqual(['Node REPL', 'Ubuntu']);
  });

  it("reads Git for Windows' fragment as the Git row and a custom Windows Terminal profile, read only", () => {
    const fragment = 'C:\\ProgramData\\Microsoft\\Windows Terminal\\Fragments\\Git\\git-bash.json';
    const settings = 'C:\\Users\\dev\\AppData\\Local\\Packages\\Microsoft.WindowsTerminal_8wekyb3d8bbwe\\LocalState\\settings.json';
    const bash = 'C:\\Program Files\\Git\\bin\\bash.exe';
    const node = 'C:\\Tools\\node.exe';
    const host = fakeDetectionHost({
      env: { ...ENV, PATH: 'C:\\Tools' },
      files: {
        [fragment]: JSON.stringify({ profiles: [{ name: 'Git Bash', commandline: `"${bash}" -i -l` }] }),
        [settings]: '// comment\n{ "profiles": { "list": [ { "name": "Node REPL", "commandline": "node.exe" }, ] } }',
        [bash]: '',
        [node]: '',
      },
    });
    expect(fragmentProfiles(host)).toEqual([
      { id: 'fragment:Git:Git Bash', name: 'Git Bash', kind: 'gitbash', source: 'git', file: bash, args: ['-i', '-l'] },
    ]);
    expect(windowsTerminalProfiles(host)).toEqual([
      { id: 'wt:Node REPL', name: 'Node REPL', kind: 'custom', source: 'windowsterminal', file: node, args: [] },
    ]);
  });

  it('probes Git Bash next to the installed git', () => {
    const bash = 'C:\\Program Files\\Git\\bin\\bash.exe';
    expect(gitBashProfile(fakeDetectionHost({ env: ENV, files: { [bash]: '' } }))[0]).toMatchObject({ id: 'git-bash', file: bash });
    expect(gitBashProfile(fakeDetectionHost({ env: ENV }))).toEqual([]);
  });
});
