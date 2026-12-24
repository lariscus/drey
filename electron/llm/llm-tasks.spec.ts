import { describe, expect, it } from 'vitest';
import { LlmTaskRegistry } from './llm-tasks';

describe('LlmTaskRegistry', () => {
  it('aborts a running task on cancel', async () => {
    const registry = new LlmTaskRegistry();
    let seen: AbortSignal | null = null;
    let release = (): void => undefined;
    const work = registry.run('t1', (signal) => {
      seen = signal;
      return new Promise<void>((resolve) => (release = resolve));
    });
    expect(registry.cancel('t1')).toBe(true);
    expect(seen!.aborted).toBe(true);
    release();
    await work;
    expect(registry.size).toBe(0);
  });

  // req-464: Stop can be pressed before main has registered the ask's call.
  it('starts a task aborted when its id was cancelled before it ran', async () => {
    const registry = new LlmTaskRegistry();
    expect(registry.cancel('early')).toBe(false);
    const aborted = await registry.run('early', async (signal) => signal.aborted);
    expect(aborted).toBe(true);
    // Consumed: a later task under another id runs normally.
    expect(await registry.run('later', async (signal) => signal.aborted)).toBe(false);
  });

  it('remembers only the most recent early cancels', async () => {
    const registry = new LlmTaskRegistry();
    registry.cancel('oldest');
    for (let i = 0; i < 40; i++) {
      registry.cancel(`id-${i}`);
    }
    expect(await registry.run('oldest', async (signal) => signal.aborted)).toBe(false);
    expect(await registry.run('id-39', async (signal) => signal.aborted)).toBe(true);
  });
});
