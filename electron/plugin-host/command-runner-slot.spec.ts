import { describe, expect, it, vi } from 'vitest';
import type { CommandRunner } from '../../shared/plugin-api';
import { CommandRunnerSlot } from './command-runner-slot';

const runner = (): CommandRunner => ({ run: async () => ({ runId: 'r', stop: async () => undefined }) });

const log = vi.fn();

describe('CommandRunnerSlot (SDK 1.177, review point 15)', () => {
  it('takes the Terminal plugin\'s runner and lets it go', () => {
    const slot = new CommandRunnerSlot(log);
    const mine = runner();
    const letGo = slot.register('terminal', mine);
    expect(slot.current()).toBe(mine);
    letGo();
    expect(slot.current()).toBeNull();
  });

  it('refuses any other plugin', () => {
    const slot = new CommandRunnerSlot(log);
    expect(() => slot.register('tickets', runner())).toThrow('may not register a command runner');
    expect(slot.current()).toBeNull();
  });

  it('refuses a second runner with a log line; the first stays until it lets go', () => {
    const slot = new CommandRunnerSlot(log);
    const first = runner();
    const letGo = slot.register('terminal', first);
    slot.register('terminal', runner())();
    expect(slot.current()).toBe(first);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('already registered'));
    letGo();
    expect(slot.current()).toBeNull();
  });
});
