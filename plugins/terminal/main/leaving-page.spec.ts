import { describe, expect, it } from 'vitest';
import type { KeptLayout } from '../shared/protocol';
import { LeavingPage } from './leaving-page';
import { SessionRegistry } from './session-registry';

const LAYOUT: KeptLayout = { tabs: [{ kind: 'leaf' }], active: 0 };

function harness() {
  const registry = new SessionRegistry();
  registry.add('shell', 7, 'pwsh');
  registry.add('other', 8, 'pwsh');
  const ended: string[] = [];
  const parked: unknown[] = [];
  const held = new Set<string>();
  const front = { workspace: 'garden' as string | null };
  const page = new LeavingPage({
    registry,
    end: { end: async (id) => void ended.push(`tree:${id}`), hangUp: async (id) => void ended.push(`hangup:${id}`) },
    kept: { holds: (id) => held.has(id), park: (...args) => void parked.push(args), forgetWindow: () => [] },
    workspace: async () => front.workspace,
  });
  return { page, ended, parked, held, front, registry };
}

describe('LeavingPage', () => {
  it('ends everything started from the terminals of a closed window, and of that one only', async () => {
    const { page, ended, held, registry } = harness();
    registry.add('elsewhere', 7, 'pwsh');
    held.add('elsewhere');
    await page.left(7, true);
    expect(ended).toEqual(['tree:shell', 'tree:elsewhere']);
  });

  it('only hangs up when the page is loaded anew or crashed, and leaves the terminals of other workspaces alone', async () => {
    const { page, ended, held, registry } = harness();
    registry.add('elsewhere', 7, 'pwsh');
    held.add('elsewhere');
    await page.left(7, false);
    expect(ended).toEqual(['hangup:shell']);
  });

  it('ends nothing when another workspace is in front: the terminals are kept for the one left', async () => {
    const { page, ended, parked, front } = harness();
    await page.announce(7, LAYOUT);
    front.workspace = 'studio';
    void page.left(7, false);
    await page.settled;
    expect(ended).toEqual([]);
    expect(parked).toEqual([[7, 'garden', LAYOUT, ['shell']]]);
  });

  it('hangs up when the switch did not come about, and forgets that it was announced', async () => {
    const { page, ended, front } = harness();
    await page.announce(7, LAYOUT);
    await page.left(7, false);
    front.workspace = 'studio';
    await page.left(7, false);
    expect(ended).toEqual(['hangup:shell', 'hangup:shell']);
  });

  it('keeps no announcement of a window without a terminal', async () => {
    const { page, ended, front, registry } = harness();
    await page.announce(9, LAYOUT);
    front.workspace = 'studio';
    registry.add('first', 9, 'pwsh');
    await page.left(9, false);
    expect(ended).toEqual(['hangup:first']);
  });
});
