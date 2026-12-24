import { describe, expect, it } from 'vitest';
import { createQuitGuard, type QuitGuardDeps } from './quit-guard';

function guard(over: Partial<QuitGuardDeps> & { asked?: number[]; named?: (readonly string[])[] } = {}): () => Promise<boolean> {
  const asked = over.asked ?? [];
  return createQuitGuard({
    sessions: () => ['a', 'b', 'c'],
    running: async (sessions) => sessions.filter((id) => id !== 'c').length,
    confirmClose: async () => undefined,
    leftovers: async () => [],
    agreed: () => undefined,
    ask: async (count, leftovers) => {
      asked.push(count);
      over.named?.push(leftovers);
      return false;
    },
    ...over,
  });
}

describe('the terminal quit guard (req-601c)', () => {
  it('says that the owner agreed only for the quit he said yes to', async () => {
    const agreed: boolean[] = [];
    const yes = async (): Promise<boolean> => true;
    await run({ ask: yes });
    expect(agreed).toEqual([false, true]);
    agreed.length = 0;
    await run({ confirmClose: async () => false });
    await run({ running: async () => 0 });
    expect(agreed).toEqual([false, false]);

    async function run(over: Partial<QuitGuardDeps>): Promise<void> {
      await createQuitGuard({ sessions: () => ['a'], running: async () => 1, leftovers: async () => [], confirmClose: async () => true, ask: yes, agreed: (answer) => void agreed.push(answer), ...over })();
    }
  });

  it('asks once with the number of terminals running a program, and the answer decides', async () => {
    const asked: number[] = [];
    expect(await guard({ asked })()).toBe(false);
    expect(asked).toEqual([2]);
  });

  it('asks for what an ended command left running, in the same question', async () => {
    const asked: number[] = [];
    const named: (readonly string[])[] = [];
    const leftovers = async (): Promise<readonly string[]> => ['MyApp'];
    expect(await guard({ asked, named, leftovers, running: async () => 0 })()).toBe(false);
    expect(asked).toEqual([0]);
    expect(named).toEqual([['MyApp']]);
    expect(await guard({ asked, leftovers, confirmClose: async () => false })()).toBe(true);
    expect(asked).toEqual([0]);
  });

  it('lets Drey close without asking when only shells run, nothing runs, or the ask is off', async () => {
    const asked: number[] = [];
    expect(await guard({ asked, running: async () => 0 })()).toBe(true);
    expect(await guard({ asked, sessions: () => [] })()).toBe(true);
    expect(await guard({ asked, confirmClose: async () => false })()).toBe(true);
    expect(asked).toEqual([]);
  });
});
