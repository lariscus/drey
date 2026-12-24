import { describe, expect, it } from 'vitest';
import { ShownIndexes, shownVaultRounds, unreadNames } from './shown-indexes';

/** An index whose round over a vault ends when the spec says so. */
function world() {
  const rounds: { vaultId: string; force: boolean; end: () => void }[] = [];
  const closed: string[] = [];
  const index = new ShownIndexes((vaultId: string) => ({
    state: 'ready' as const,
    unread: [] as readonly string[],
    ignoresSome: false,
    isIgnored: () => false,
    ready: async () => true,
    close: () => void closed.push(vaultId),
    requestRebuild: (options?: { force?: boolean }) => new Promise<void>((end) => rounds.push({ vaultId, force: options?.force === true, end })),
  }));
  let open: string[] = [];
  let changes = 0;
  const listings: (() => void)[] = [];
  let holdListings = false;
  const rebuildAll = shownVaultRounds(
    {
      listVaults: async () => {
        const ids = [...open];
        if (holdListings) {
          await new Promise<void>((resolve) => listings.push(resolve));
        }
        return ids.map((id) => ({ id }));
      },
    },
    index,
    () => changes++,
  );
  return { index, rounds, closed, rebuildAll, listings, open: (...ids: string[]) => (open = ids), hold: (on: boolean) => (holdListings = on), changes: () => changes };
}

const settle = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

describe('shownVaultRounds', () => {
  it('drops the vaults of the workspace that was left before the new ones are read, and says so', async () => {
    const w = world();
    w.index.of('old');
    w.open('new');
    void w.rebuildAll(false);
    await settle();
    expect(w.index.get('old')).toBeUndefined();
    expect(w.closed).toEqual(['old']);
    expect(w.changes()).toBe(1);
    w.rounds[0]!.end();
    await settle();
    expect(w.changes()).toBe(2);
  });

  it('lets a slower round for a workspace that was left again drop nothing', async () => {
    const w = world();
    w.hold(true);
    w.open('b');
    const first = w.rebuildAll(true);
    w.open('a');
    const second = w.rebuildAll(false);
    w.listings[1]!();
    await settle();
    w.listings[0]!();
    await first;
    expect(w.index.get('a')).toBeDefined();
    expect(w.index.get('b')).toBeUndefined();
    // The force of the round that was passed over is not lost.
    expect(w.rounds.map(({ vaultId, force }) => [vaultId, force])).toEqual([['a', true]]);
    w.rounds[0]!.end();
    await second;
  });

  it('makes no index for a note of a vault that was left while the note was read', async () => {
    const w = world();
    w.open('a');
    void w.rebuildAll(false);
    await settle();
    expect(w.index.forNote('b')).toBeUndefined();
    expect(w.index.forNote('a')).toBeDefined();
  });
});

describe('unreadNames', () => {
  const VAULTS = [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }];
  const names = (unread: Record<string, string[]>): string[] => unreadNames(VAULTS, { unread: (id) => unread[id] ?? [] }, (count) => `${count} more`);

  it('names a vault as a whole or the places in it, and counts what is too many', () => {
    expect(names({ one: [''] })).toEqual(['One']);
    expect(names({ two: ['a', 'b/c.md'] })).toEqual(['Two/a', 'Two/b/c.md']);
    expect(names({ one: ['a', 'b', 'c', 'd', 'e'] })).toEqual(['One/a', 'One/b', 'One/c', '2 more']);
  });
});
