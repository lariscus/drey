import { describe, expect, it } from 'vitest';
import { unreadWorkspaces, type RuledWorkspace } from '../../packages/workspace/src/registered';
import type { VaultStatus } from '../../shared/plugin-api/vault-types';
import { TurnProject } from './turn-project';

const workspace = (id: string, active: boolean, more: Partial<RuledWorkspace> = {}): RuledWorkspace => ({ id, name: id, color: '', icon: '', purpose: '', active, sources: [], ...more });

describe('the workspaces of a running turn', () => {
  let listed: readonly RuledWorkspace[] = [];
  const project = new TurnProject({ activeVaultId: () => null, listVaults: () => [], listAllVaults: () => [], listWorkspaces: () => listed });
  const shown = (): string[] => project.listWorkspaces().map(({ id, active }) => (active ? `[${id}]` : id));

  it('keep the open one of the turn, and take a mark set meanwhile', async () => {
    listed = [workspace('a', true), workspace('b', false)];
    await project.within(async () => {
      await Promise.resolve();
      listed = [workspace('a', false, { pia: { default: 'none' } }), workspace('b', true)];
      expect(shown()).toEqual(['[a]', 'b']);
      expect(project.listWorkspaces()[0]?.pia).toEqual({ default: 'none' });
      listed = [workspace('b', true)];
      expect(shown()).toEqual(['b', '[a]']);
    });
    expect(shown()).toEqual(['[b]']);
  });

  it('are those of a card whose workspace is no longer in front, with its own folders', async () => {
    const vault = (id: string): VaultStatus => ({ id, name: id, path: `E:/${id}`, exists: true, active: id === 'a1' });
    const source = (vaultId: string): RuledWorkspace['sources'][number] => ({ name: vaultId, kind: 'main', vaultId, path: vaultId, exists: true });
    const front = [workspace('a', true, { sources: [source('a1')] }), workspace('b', false, { sources: [source('b1'), source('b2')] })];
    const home = new TurnProject({ activeVaultId: () => 'a1', listVaults: () => [vault('a1')], listAllVaults: () => ['a1', 'b1', 'b2'].map(vault), listWorkspaces: () => front });
    const seen = async (): Promise<unknown> => [home.workspaceId(), home.activeVaultId(), home.listVaults().map(({ id, active }) => (active ? `[${id}]` : id))];
    expect(await home.in('b', seen)).toEqual(['b', 'b1', ['[b1]', 'b2']]);
    expect(await seen()).toEqual(['a', 'a1', ['[a1]']]);
    expect(home.in('gone', seen)).toBeNull();
    expect(home.in(null, seen)).toBeNull();
  });

  it('stay closed while the list cannot be read', async () => {
    listed = [workspace('a', true)];
    await project.within(async () => {
      listed = unreadWorkspaces([{ id: 'v', name: 'v', path: 'E:/v' }]);
      expect(project.listWorkspaces()).toBe(listed);
    });
  });
});
