import type { PaneLayoutSnapshot } from '../panes';
import type { SessionTab } from './session-snapshot';
import { standingOf, withWaiting } from './waiting-tabs';

/** A band of the tabs, one pane each. */
function band(keys: readonly string[], front = keys[0] ?? null, from = 1): PaneLayoutSnapshot {
  const ids = keys.length === 0 ? [`p${from}`] : keys.map((_, at) => `p${from + at}`);
  const panes = Object.fromEntries(ids.map((id, at) => [id, { id, tabs: keys[at] === undefined ? [] : [keys[at]], active: keys[at] ?? null }]));
  const active = ids[Math.max(0, keys.indexOf(front ?? ''))]!;
  const leaves = ids.map((paneId) => ({ kind: 'leaf' as const, paneId }));
  return { root: leaves.length === 1 ? leaves[0]! : { kind: 'split', id: 'band', direction: 'row', children: leaves, sizes: leaves.map(() => 1) }, panes, focusedId: active, active };
}

const keysOf = (layout: PaneLayoutSnapshot): string[] =>
  (layout.root.kind === 'leaf' ? [layout.root] : layout.root.children).flatMap((leaf) => (leaf.kind === 'leaf' ? layout.panes[leaf.paneId]!.tabs : []));

describe('the places of tabs that wait for their folder', () => {
  it('are beside the neighbours they had, whatever was opened and closed since', () => {
    const now = { notes: band(['b', 'new', 'd'], 'new', 7) };
    const out = withWaiting(now, { notes: band(['a', 'b', 'c', 'gone', 'd', 'e'], 'c') }, new Set(['a', 'c', 'e']));
    expect(keysOf(out['notes']!)).toEqual(['a', 'b', 'c', 'new', 'd', 'e']);
    expect(out['notes']!.panes[out['notes']!.active!]!.active).toBe('new');
    expect(new Set(Object.keys(out['notes']!.panes)).size).toBe(6);
  });

  it('are all there is when nothing else is open, the one in front in front', () => {
    const out = withWaiting({ notes: band([]) }, { notes: band(['a', 'b'], 'b') }, new Set(['a', 'b']));
    expect(keysOf(out['notes']!)).toEqual(['a', 'b']);
    expect(out['notes']!.panes[out['notes']!.focusedId]!.active).toBe('b');
  });

  it('are kept in a view that lost all its tabs, and in a dock', () => {
    const docked: PaneLayoutSnapshot = { ...band(['a']), dock: { right: { paneId: 'p9', height: 300 } } };
    const before = { notes: band(['a']), mine: { ...docked, panes: { ...docked.panes, p9: { id: 'p9', tabs: ['x', 'c'], active: 'c' } } } };
    const out = withWaiting({ notes: band(['z'], 'z', 4) }, before, new Set(['a', 'c']));
    expect(keysOf(out['notes']!)).toEqual(['a', 'z']);
    expect(keysOf(out['mine']!)).toEqual(['a']);
    const place = out['mine']!.dock!.right!;
    expect([place.height, out['mine']!.panes[place.paneId]]).toEqual([300, { id: place.paneId, tabs: ['c'], active: 'c' }]);
  });
});

describe('whether a tab waits', () => {
  const tab = (vaultId: string | null, backupId?: string): SessionTab => ({ vaultId, path: 'a.md', kind: 'text', onDisk: true, ...(backupId === undefined ? {} : { backupId }) });
  const [here, away] = [{ id: 'v', exists: true }, { id: 'w', exists: false }];

  it('it does for its missing folder; one taken out of the workspace is gone, unless a folder is missing', () => {
    expect(standingOf(tab('v'), [here, away])).toBe('here');
    expect(standingOf(tab('w'), [here, away])).toBe('waits');
    expect(standingOf(tab(null), [])).toBe('here');
    expect(standingOf(tab('x'), [here])).toBe('gone');
    expect(standingOf(tab('x', 'copy'), [here])).toBe('waits');
    expect(standingOf(tab('x'), [here, away])).toBe('waits');
    expect(standingOf(tab('x'), [])).toBe('waits');
  });
});
