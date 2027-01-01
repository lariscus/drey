import { describe, expect, it } from 'vitest';
import { createQuitGuard, type QuitGuardDeps } from './quit-guard';

const runs = (count: number, ...left: string[]) => async () => ({ count, left });

function guard(over: Partial<QuitGuardDeps> & { asked?: unknown[] } = {}): () => Promise<boolean> {
  return createQuitGuard({
    running: runs(2),
    asks: async () => true,
    agreed: () => undefined,
    ask: async (count, left) => {
      over.asked?.push([count, left]);
      return false;
    },
    ...over,
  });
}

describe('the terminal quit guard', () => {
  it('says that the owner agreed only for the quit he said yes to', async () => {
    const agreed: boolean[] = [];
    const base: Partial<QuitGuardDeps> = { ask: async () => true, agreed: (answer) => void agreed.push(answer) };
    await guard(base)();
    expect(agreed).toEqual([false, true]);
    agreed.length = 0;
    await guard({ ...base, asks: async () => false })();
    await guard({ ...base, running: runs(0) })();
    expect(agreed).toEqual([false, false]);
  });

  it('asks once, for the terminals that run a program and for what an ended command left running', async () => {
    const asked: unknown[] = [];
    expect(await guard({ asked })()).toBe(false);
    expect(await guard({ asked, running: runs(0, 'MyApp') })()).toBe(false);
    expect(asked).toEqual([[2, []], [0, ['MyApp']]]);
  });

  it('lets Drey close without asking when nothing runs or the ask is off', async () => {
    const asked: unknown[] = [];
    expect(await guard({ asked, running: runs(0) })()).toBe(true);
    expect(await guard({ asked, asks: async () => false })()).toBe(true);
    expect(asked).toEqual([]);
  });
});
