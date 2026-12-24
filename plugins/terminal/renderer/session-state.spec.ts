import { describe, expect, it } from 'vitest';
import { leaf, splitPane } from './pane-tree';
import { restoreTabs } from './session-keeper';
import { prunePane, readSession, savePane, savedLeaves } from './session-state';
import { restoredFolder } from './start-folder';
import { TerminalTabs } from './tab-model';

const PANES: Record<string, { profileId: string; cwd: string }> = {
  a: { profileId: 'pwsh', cwd: 'C:\\Vault' },
  b: { profileId: 'wsl:Ubuntu', cwd: 'C:\\Vault\\scripts' },
};

describe('the saved terminal layout (req-601c)', () => {
  it('saves a split tab with the profile and folder of each pane, never what it showed', () => {
    const tree = splitPane(leaf('a'), 'a', 'down', 'b');
    expect(savePane(tree, (id) => PANES[id])).toEqual({
      kind: 'split',
      direction: 'down',
      ratio: 0.5,
      first: { kind: 'leaf', profileId: 'pwsh', cwd: 'C:\\Vault' },
      second: { kind: 'leaf', profileId: 'wsl:Ubuntu', cwd: 'C:\\Vault\\scripts' },
    });
  });

  it('reads untrusted config: malformed panes and tabs drop, the active index is clamped', () => {
    const raw = {
      tabs: [
        { kind: 'leaf', profileId: 'cmd', cwd: 'C:\\Vault' },
        { kind: 'split', direction: 'sideways', first: {}, second: {} },
        { kind: 'split', direction: 'right', ratio: 9, first: { kind: 'leaf', profileId: 'a', cwd: 'C:\\x' }, second: { kind: 'leaf' } },
      ],
      active: 7,
    };
    const session = readSession(raw);
    expect(session?.tabs).toEqual([
      { kind: 'leaf', profileId: 'cmd', cwd: 'C:\\Vault' },
      { kind: 'leaf', profileId: 'a', cwd: 'C:\\x' },
    ]);
    expect(session?.active).toBe(1);
    expect(readSession({ tabs: [] })).toBeNull();
    expect(readSession('nope')).toBeNull();
  });

  it('prunes panes whose profile is gone and keeps the rest of the tree', () => {
    const tab = savePane(splitPane(leaf('a'), 'a', 'right', 'b'), (id) => PANES[id])!;
    expect(prunePane(tab, (pane) => pane.profileId !== 'wsl:Ubuntu')).toEqual({ kind: 'leaf', profileId: 'pwsh', cwd: 'C:\\Vault' });
    expect(prunePane(tab, () => false)).toBeNull();
    expect(savedLeaves(tab).map((pane) => pane.profileId)).toEqual(['pwsh', 'wsl:Ubuntu']);
  });

  it('rebuilds the tabs with new panes, the saved active tab active, a tab with no known profile left out', () => {
    const tabs = new TerminalTabs();
    const profile = (id: string, name: string) => ({ id, name, kind: 'pwsh' as const, detected: true, source: 'powershell' as const, hidden: false, isDefault: false, program: 'pwsh.exe', args: [] });
    const panes = restoreTabs(
      tabs,
      {
        tabs: [
          { kind: 'leaf', profileId: 'gone', cwd: 'C:\\Vault' },
          { kind: 'split', direction: 'right', ratio: 0.4, first: { kind: 'leaf', profileId: 'pwsh', cwd: 'C:\\Vault' }, second: { kind: 'leaf', profileId: 'pwsh', cwd: 'C:\\Vault\\a' } },
          { kind: 'leaf', profileId: 'pwsh', cwd: 'C:\\Vault\\b' },
        ],
        active: 1,
      },
      [profile('pwsh', 'PowerShell 7')],
    );
    expect(panes.map((pane) => pane.cwd)).toEqual(['C:\\Vault', 'C:\\Vault\\a', 'C:\\Vault\\b']);
    expect(tabs.tabs).toHaveLength(2);
    expect(tabs.activeTab).toBe(tabs.tabs[0]);
    expect(tabs.activeTab!.root).toMatchObject({ kind: 'split', direction: 'right', ratio: 0.4 });
    expect(panes[0]!.profileName).toBe('PowerShell 7');
  });

  it("starts a pane saved in another workspace's folder in the open workspace's start folder (D-181)", () => {
    // The layout is the device's; main allows only the open workspace's folders, so the saved one would be refused for good.
    const tabs = new TerminalTabs();
    const profile = { id: 'pwsh', name: 'PowerShell 7', kind: 'pwsh' as const, detected: true, source: 'powershell' as const, hidden: false, isDefault: true, program: 'pwsh.exe', args: [] };
    const vaults = [
      { path: 'E:\\Notes\\Work', exists: true, active: true, kind: 'main' as const },
      { path: 'E:\\projects\\Drey', exists: true, active: false, kind: 'repository' as const },
    ];
    const panes = restoreTabs(
      tabs,
      {
        tabs: [
          { kind: 'leaf', profileId: 'pwsh', cwd: 'E:\\projects\\lariscus', here: true },
          { kind: 'leaf', profileId: 'pwsh', cwd: 'e:\\Projects\\drey\\scripts', here: true },
        ],
        active: 0,
      },
      [profile],
      (cwd) => restoredFolder(cwd, vaults),
    );
    expect(panes.map((pane) => pane.cwd)).toEqual(['E:\\projects\\Drey', 'e:\\Projects\\drey\\scripts']);
    // The folder of *Open in terminal* stays his choice; the start folder in the place of another one is not.
    expect(panes.map((pane) => pane.here)).toEqual([undefined, true]);
    expect(readSession({ tabs: [savePane(tabs.tabs[1]!.root, (id) => tabs.pane(id))], active: 0 })?.tabs[0]).toMatchObject({ here: true });
  });
});

describe('where a restored pane starts (D-181)', () => {
  const vaults = [
    { path: '/home/me/notes', exists: true, active: true, kind: 'main' as const },
    { path: '/home/me/gone', exists: false, active: false, kind: 'repository' as const },
  ];

  it('keeps a folder inside the open workspace and moves one outside it or in a missing folder', () => {
    expect(restoredFolder('/home/me/notes/sub', vaults)).toBe('/home/me/notes/sub');
    expect(restoredFolder('/home/me/notesx', vaults)).toBe('/home/me/notes');
    expect(restoredFolder('/home/me/gone/x', vaults)).toBe('/home/me/notes');
  });

  it('keeps the saved folder when the workspace has no start folder (main then names its refusal)', () => {
    expect(restoredFolder('/elsewhere', [])).toBe('/elsewhere');
  });
});
