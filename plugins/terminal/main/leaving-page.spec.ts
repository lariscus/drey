import { describe, expect, it } from 'vitest';
import type { KeptLayout } from '../shared/protocol';
import { KeptTerminals, type PlacedLayout } from './kept-terminals';
import { LeavingPage, NO_WINDOW } from './leaving-page';
import { SessionEnd } from './session-end';
import { SessionRegistry } from './session-registry';

const layoutOf = (...ids: string[]): KeptLayout => ({ tabs: ids.map((sessionId) => ({ kind: 'leaf', sessionId })), active: 0 });

function harness(outlives = false) {
  const registry = new SessionRegistry();
  registry.add('shell', 7, 'pwsh');
  registry.started('shell', 11);
  registry.add('other', 8, 'pwsh');
  const ended: string[] = [];
  const remembered: (readonly PlacedLayout[])[] = [];
  const front = { workspace: 'garden' as string | null };
  const kept = new KeptTerminals({ registry, host: { ack: () => undefined, resize: () => undefined }, runs: { isHeld: () => false, adopt: () => Promise.reject(new Error('none')) as never } });
  const end = new SessionEnd({ registry, host: { kill: (id) => void ended.push(id) }, runs: { isLive: () => false, stop: async () => undefined }, endTree: async () => undefined });
  const page = new LeavingPage({ registry, kept, end, unseen: (id) => registry.pidOf(id) === null, workspace: async () => front.workspace, outlives: () => outlives, remember: (layouts) => void remembered.push(layouts) });
  const back = (windowId: number, workspace: string): readonly string[] => kept.of(windowId, workspace, ['garden', 'studio']).sessions;
  return { page, end, ended, remembered, front, registry, kept, back };
}

describe('LeavingPage', () => {
  it('ends the terminals of a closed window, those of other workspaces too, and of that window only', async () => {
    const { page, ended, registry, kept } = harness();
    registry.add('elsewhere', 7, 'pwsh');
    kept.park(7, 'studio', layoutOf('elsewhere'), ['elsewhere']);
    await page.left(7, true);
    expect(ended.sort()).toEqual(['elsewhere', 'shell']);
  });

  it('keeps the terminals of a page that goes for the workspace it was loaded for, also of one that only crashed', async () => {
    const { page, ended, front, back } = harness();
    await page.tell(7, layoutOf('shell'));
    await page.left(7, false);
    expect(back(7, 'garden')).toEqual(['shell']);
    front.workspace = 'studio';
    await page.tell(7, layoutOf());
    void page.left(7, false);
    await page.settled;
    expect([back(7, 'garden'), back(7, 'studio')]).toEqual([['shell'], []]);
    expect(ended).toEqual([]);
  });

  it('gives the next page no shell that still ends, and none that was still starting: its pane gets another one', async () => {
    const { page, end, ended, registry, back } = harness();
    registry.add('starting', 7, 'pwsh');
    registry.add('closed', 7, 'pwsh');
    registry.started('closed', 12);
    await end.end('closed'); // its exit is not there yet
    await page.tell(7, layoutOf('shell'));
    await page.left(7, false);
    expect([ended, back(7, 'garden')]).toEqual([['closed', 'starting'], ['shell']]);
  });

  it('leaves terminals that outlive Drey to the next window, and remembers at every step how all of them stood', async () => {
    const { page, ended, remembered, kept, registry, back } = harness(true);
    await page.tell(7, layoutOf('shell'));
    await page.left(7, true);
    expect(ended).toEqual([]);
    expect(remembered).toEqual([[{ workspace: 'garden', layout: layoutOf('shell') }], [{ workspace: 'garden', layout: layoutOf('shell') }]]);
    expect([registry.ownerOf('shell'), registry.ownerOf('other')]).toEqual([NO_WINDOW, 8]);
    kept.moveTo(NO_WINDOW, 9);
    expect(back(9, 'garden')).toEqual(['shell']);
  });
});
