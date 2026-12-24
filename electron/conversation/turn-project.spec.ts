import { describe, expect, it } from 'vitest';
import { unreadWorkspaces, type RuledWorkspace } from '../../packages/workspace/src/registered';
import { TurnProject } from './turn-project';

const workspace = (id: string, active: boolean, more: Partial<RuledWorkspace> = {}): RuledWorkspace => ({ id, name: id, color: '', icon: '', purpose: '', active, sources: [], ...more });

describe('the workspaces of a running turn', () => {
  let listed: readonly RuledWorkspace[] = [];
  const project = new TurnProject({ activeVaultId: () => null, listVaults: () => [], listWorkspaces: () => listed });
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

  it('stay closed while the list cannot be read', async () => {
    listed = [workspace('a', true)];
    await project.within(async () => {
      listed = unreadWorkspaces([{ id: 'v', name: 'v', path: 'E:/v' }]);
      expect(project.listWorkspaces()).toBe(listed);
    });
  });
});
