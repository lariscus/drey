import { describe, expect, it } from 'vitest';
import { RENAME_LINE_DELAY_MS, RenameProgressLine, type LineTimers } from './rename-progress-line';

/** Timers the spec fires by hand. */
function fakeTimers(): LineTimers & { fire(): void; pending(): number } {
  const jobs = new Map<number, () => void>();
  let next = 0;
  return {
    set: (run) => {
      jobs.set(++next, run);
      return next;
    },
    clear: (handle) => void jobs.delete(handle as number),
    fire: () => {
      const run = [...jobs.values()];
      jobs.clear();
      run.forEach((job) => job());
    },
    pending: () => jobs.size,
  };
}

const at = (opId: string, done: number, total = 8000) => ({ opId, phase: 'checking' as const, done, total });

describe('RenameProgressLine (req-792)', () => {
  it('waits for the threshold before it shows anything', () => {
    const timers = fakeTimers();
    const line = new RenameProgressLine(RENAME_LINE_DELAY_MS, timers);
    line.begin('op-1');
    line.push(at('op-1', 1200));
    expect(line.shown()).toBeNull();
    timers.fire();
    expect(line.shown()).toEqual(at('op-1', 1200));
    line.push(at('op-1', 3200));
    expect(line.shown()).toEqual(at('op-1', 3200));
  });

  it('shows nothing for a rename that answers before the threshold', () => {
    const timers = fakeTimers();
    const line = new RenameProgressLine(RENAME_LINE_DELAY_MS, timers);
    line.begin('op-1');
    line.push(at('op-1', 10, 10));
    line.end();
    expect(timers.pending()).toBe(0);
    expect(line.shown()).toBeNull();
  });

  it('ignores the pushes of another operation and hides at the end', () => {
    const timers = fakeTimers();
    const line = new RenameProgressLine(RENAME_LINE_DELAY_MS, timers);
    line.begin('op-2');
    timers.fire();
    line.push(at('op-1', 500));
    expect(line.shown()).toBeNull();
    line.push(at('op-2', 500));
    expect(line.shown()?.done).toBe(500);
    line.end();
    expect(line.shown()).toBeNull();
    expect(line.current()).toBeNull();
  });
});
