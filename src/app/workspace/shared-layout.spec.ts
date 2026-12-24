import type { WorkspaceView } from '../../../shared/ipc-api';
import { startFromShared, usedWorkspaceIds, vaultsOfOpenAlone } from './shared-layout';

const same = (raw: string): string => raw;

describe('startFromShared', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('copies the shared layout once, and leaves it for the next workspace', () => {
    localStorage.setItem('dock', 'shared');
    startFromShared('dock:a', 'dock', (raw) => `${raw} for a`);
    expect(localStorage.getItem('dock:a')).toBe('shared for a');
    localStorage.setItem('dock', 'changed');
    startFromShared('dock:a', 'dock', same);
    expect(localStorage.getItem('dock:a')).toBe('shared for a');
    startFromShared('dock:b', 'dock', same);
    expect(localStorage.getItem('dock:b')).toBe('changed');
  });

  it('does nothing without a shared layout, and for plain vaults', () => {
    startFromShared('dock:a', 'dock', same);
    expect(localStorage.getItem('dock:a')).toBeNull();
    localStorage.setItem('dock', 'shared');
    startFromShared('dock', 'dock', () => 'changed');
    expect(localStorage.getItem('dock')).toBe('shared');
  });

  it('leaves the shared layout alone when it is damaged or the storage is full', () => {
    localStorage.setItem('dock', '{ damaged');
    startFromShared('dock:a', 'dock', (raw) => JSON.stringify(JSON.parse(raw)));
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    startFromShared('dock:a', 'dock', same);
    expect(localStorage.getItem('dock:a')).toBeNull();
    expect(localStorage.getItem('dock')).toBe('{ damaged');
  });
});

describe('usedWorkspaceIds', () => {
  it('names every workspace this window keeps something of, and nothing else', () => {
    localStorage.clear();
    for (const key of ['drey.session', 'drey.session:a', 'drey.session:a.unread-2026-12-23T10:00:00.000Z', 'drey.dock:b-2', 'drey.views.saved:c', 'drey.session.released', 'drey.conversation.draft:e', 'drey.views']) {
      localStorage.setItem(key, '{}');
    }
    expect(usedWorkspaceIds().sort()).toEqual(['a', 'b-2', 'c']);
    localStorage.clear();
  });
});

describe('vaultsOfOpenAlone', () => {
  it('names the vaults of the open workspace that no other one holds', () => {
    const view = (active: boolean, ...vaults: string[]): WorkspaceView => ({ active, sources: vaults.map((vaultId) => ({ vaultId })) }) as unknown as WorkspaceView;
    expect([...vaultsOfOpenAlone([view(true, 'notes', 'docs'), view(false, 'docs', 'other')])]).toEqual(['notes']);
    expect([...vaultsOfOpenAlone([])]).toEqual([]);
  });
});
