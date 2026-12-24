import { describe, expect, it } from 'vitest';
import type { RenameLinksProgress } from '../shared/ipc-api';
import { RENAME_PROGRESS_INTERVAL_MS, RenameProgressRegistry } from './rename-progress';

describe('RenameProgressRegistry (req-792)', () => {
  it('pushes at a calm rate, the first and the last count always', () => {
    let now = 0;
    const sent: RenameLinksProgress[] = [];
    const registry = new RenameProgressRegistry(() => now);
    const watch = registry.watch(1, 'op', (p) => sent.push(p));
    for (let done = 1; done <= 100; done++) {
      now += 10;
      watch.progress('checking', done, 100);
    }
    expect(sent[0]).toEqual({ opId: 'op', phase: 'checking', done: 1, total: 100 });
    expect(sent.at(-1)?.done).toBe(100);
    expect(sent.length).toBeLessThanOrEqual(Math.ceil((100 * 10) / RENAME_PROGRESS_INTERVAL_MS) + 2);
    watch.progress('updating', 1, 3);
    expect(sent.at(-1)).toEqual({ opId: 'op', phase: 'updating', done: 1, total: 3 });
  });

  it('answers a cancel of the running operation only, and forgets it at the end', () => {
    const registry = new RenameProgressRegistry();
    const watch = registry.watch(1, 'op', () => undefined);
    registry.cancel(1, 'other');
    expect(watch.cancelled()).toBe(false);
    registry.cancel(1, 'op');
    expect(watch.cancelled()).toBe(true);
    registry.end(1, 'op');
    expect(watch.cancelled()).toBe(false);
    registry.cancel(1, 'op');
    expect(registry.watch(1, 'op', () => undefined).cancelled()).toBe(false);
  });

  it('two windows with the same id never cancel or end each other (review finding 5)', () => {
    const registry = new RenameProgressRegistry();
    const first = registry.watch(1, 'rename-1', () => undefined);
    const second = registry.watch(2, 'rename-1', () => undefined);
    registry.cancel(2, 'rename-1');
    expect(first.cancelled()).toBe(false);
    expect(second.cancelled()).toBe(true);
    registry.end(2, 'rename-1');
    registry.cancel(1, 'rename-1');
    expect(first.cancelled()).toBe(true);
  });

  it('a rename without an id is watched silently', () => {
    const watch = new RenameProgressRegistry().watch(1, undefined, () => {
      throw new Error('no push expected');
    });
    watch.progress('checking', 1, 1);
    expect(watch.cancelled()).toBe(false);
  });
});
