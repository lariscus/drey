import { describe, expect, it } from 'vitest';
import { QuitWork, type QuitWorkDeps } from './quit-work';

function quitting(over: Partial<QuitWorkDeps> = {}) {
  const calls: string[] = [];
  const quit = new QuitWork({
    host: { outlives: true, empty: async () => void calls.push('empty') },
    registry: { all: () => ['a', 'b'] },
    programs: { count: async () => 0 },
    leftovers: { look: async () => undefined, programs: () => [] },
    runs: { stopAllNow: (withLeftovers) => void calls.push(withLeftovers ? 'runs and leftovers' : 'runs') },
    end: async (id) => void calls.push(id),
    asks: async () => true,
    t: ((key: string, { n }: { n: number }) => `${key} ${n}`) as unknown as QuitWorkDeps['t'],
    countMs: 1,
    ...over,
  });
  return { quit, calls };
}

describe('QuitWork', () => {
  it('counts every terminal when nobody can say in time what runs: Drey would take a late answer for none', async () => {
    const { quit } = quitting({ programs: { count: () => new Promise(() => undefined) } });
    expect(await quit.count()).toBe(2);
    expect(quit.words).toBe('terminal.quit.runs 2');
  });

  it('leaves alone what ended commands left when the owner wants no question: nobody told him', async () => {
    const { quit, calls } = quitting({ asks: async () => false });
    expect(await quit.count()).toBe(0);
    await quit.endAll();
    expect(calls[0]).toBe('runs');
  });

  it('ends the terminals of this Drey, and waits until the host told of it', async () => {
    const { quit, calls } = quitting();
    await quit.count();
    await quit.endAll();
    expect(calls).toEqual(['runs and leftovers', 'a', 'b', 'empty']);
  });
});
