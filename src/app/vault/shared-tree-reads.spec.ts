import { describe, expect, it } from 'vitest';
import type { VaultFileEntry } from '../../../shared/ipc-api';
import { SharedTreeReads } from './shared-tree-reads';

/** A lister whose walks settle only when the spec says so. */
function lister(): {
  readonly reads: SharedTreeReads;
  readonly calls: string[];
  settleAll(): void;
} {
  const calls: string[] = [];
  const pending: Array<() => void> = [];
  const reads = new SharedTreeReads((vaultId) => {
    calls.push(vaultId);
    return new Promise<VaultFileEntry[]>((resolve) => {
      pending.push(() => resolve([{ name: `${vaultId}-${calls.length}`, relativePath: 'x', type: 'file' }]));
    });
  });
  return { reads, calls, settleAll: () => pending.splice(0).forEach((settle) => settle()) };
}

describe('SharedTreeReads (D-161)', () => {
  it('answers every reader of one push with one walk per vault', async () => {
    const { reads, calls, settleAll } = lister();
    reads.pushed();
    const a = reads.read('v1');
    const b = reads.read('v1');
    const c = reads.read('v2');
    settleAll();
    expect(await a).toBe(await b);
    expect(await c).not.toBe(await a);
    expect(calls).toEqual(['v1', 'v2']);
  });

  it('counts one push once, whichever listener sees it first (review finding 6c)', () => {
    const { reads, calls } = lister();
    void reads.read('v1'); // a walk from before the push, still running
    reads.pushed(7); // a plugin's listener ran first
    void reads.read('v1');
    reads.pushed(7); // the Files panel's listener, same push
    void reads.read('v1');
    expect(calls).toEqual(['v1', 'v1']);
  });

  it('never joins a walk that started before the latest push', () => {
    const { reads, calls } = lister();
    void reads.read('v1');
    reads.pushed();
    void reads.read('v1');
    expect(calls).toEqual(['v1', 'v1']);
  });

  it('walks afresh for a fresh read, and later readers join that one', () => {
    const { reads, calls } = lister();
    const first = reads.read('v1');
    const fresh = reads.read('v1', { fresh: true });
    expect(reads.read('v1')).toBe(fresh);
    expect(fresh).not.toBe(first);
    expect(calls).toEqual(['v1', 'v1']);
  });

  it('keeps nothing once a walk settled', async () => {
    const { reads, calls, settleAll } = lister();
    const first = reads.read('v1');
    settleAll();
    await first;
    void reads.read('v1');
    expect(calls).toEqual(['v1', 'v1']);
  });
});
