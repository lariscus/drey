import { describe, expect, it, vi } from 'vitest';
import { SessionEnd } from './session-end';

describe('SessionEnd', () => {
  function ending() {
    const over: (() => void)[] = [];
    let pid: number | null = 42;
    const endTree = vi.fn((_pid: number) => new Promise<void>((resolve) => over.push(resolve)));
    const kill = vi.fn();
    const end = new SessionEnd({ host: { kill }, registry: { setEnding: () => undefined, pidOf: () => pid }, runs: { isLive: () => false, stop: vi.fn() }, endTree });
    return { end, endTree, kill, over, exited: () => (pid = null) };
  }

  it('asked twice at once ends the shell once, and both wait for it', async () => {
    const { end, endTree, kill, over } = ending();
    const both = [end.end('a'), end.end('a')];
    expect(endTree).toHaveBeenCalledOnce();
    expect(kill).not.toHaveBeenCalled();
    over[0]!();
    await Promise.all(both);
    expect(kill).toHaveBeenCalledOnce();
  });

  it('asks again when the end is over and the shell still runs, and not for one that exited', async () => {
    const { end, endTree, over, exited } = ending();
    const first = end.end('a');
    over[0]!();
    await first;
    const second = end.end('a');
    expect(endTree).toHaveBeenCalledTimes(2);
    over[1]!();
    await second;
    exited();
    await end.end('a');
    expect(endTree).toHaveBeenCalledTimes(2);
  });
});
