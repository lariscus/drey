import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const logged: string[] = [];
vi.mock('./logger', () => ({ logLine: (line: string) => logged.push(line) }));

import { PerfTrace } from './perf-trace';

interface PerfGlobalView {
  bursts: { ops: { component: string; op: string; count: number }[] }[];
  busy(): boolean;
  openSpans(): { component: string; op: string }[];
}

const shared = (): PerfGlobalView => (globalThis as unknown as { __dreyPerf: PerfGlobalView }).__dreyPerf;

describe('PerfTrace', () => {
  beforeEach(() => {
    logged.length = 0;
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    delete (globalThis as { __dreyPerf?: unknown }).__dreyPerf;
  });

  it('is a no-op when off', async () => {
    const trace = new PerfTrace(false);
    trace.span('a', 'b')();
    await expect(trace.trace('a', 'b', () => Promise.resolve(7))).resolves.toBe(7);
    expect((globalThis as { __dreyPerf?: unknown }).__dreyPerf).toBeUndefined();
  });

  it('groups spans into one burst that closes after a quiet spell and logs it', async () => {
    const trace = new PerfTrace(true);
    const first = trace.span('plugin:tags', 'vault.read');
    const second = trace.span('plugin:tags', 'vault.read');
    expect(shared().openSpans()).toHaveLength(2);
    first();
    second();
    await trace.trace('ipc', 'vault:list-files', () => Promise.resolve());
    expect(shared().busy()).toBe(true);
    vi.advanceTimersByTime(1600);
    expect(shared().busy()).toBe(false);
    expect(shared().bursts).toHaveLength(1);
    const ops = shared().bursts[0].ops.map((o) => `${o.component} ${o.op} ${o.count}`);
    expect(ops).toEqual(['plugin:tags vault.read 2', 'ipc vault:list-files 1']);
    expect(logged.some((line) => line.startsWith('[perf] burst') && line.includes('plugin:tags vault.read ×2'))).toBe(true);
  });

  it('keeps the burst open while a span runs and ends a span only once', () => {
    const trace = new PerfTrace(true);
    const end = trace.span('git', 'status');
    vi.advanceTimersByTime(5000);
    expect(shared().busy()).toBe(true);
    end();
    end();
    vi.advanceTimersByTime(1600);
    expect(shared().bursts[0].ops[0].count).toBe(1);
  });
});
