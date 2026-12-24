import { describe, expect, it, vi } from 'vitest';
import { shownVaultQueue } from './shown-vault';

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

describe('shownVaultQueue', () => {
  it('keeps the order of a vault\'s updates however fast the list answers', async () => {
    const delays = [3, 0];
    const listVaults = (): Promise<{ id: string }[]> =>
      new Promise((resolve) => setTimeout(() => resolve([{ id: 'a' }]), delays.shift() ?? 0));
    const queue = shownVaultQueue({ listVaults }, () => undefined);
    const ran: string[] = [];
    queue('a', () => ran.push('write'));
    queue('a', () => ran.push('delete'));
    await vi.waitFor(() => expect(ran).toHaveLength(2));
    expect(ran).toEqual(['write', 'delete']);
  });

  it('logs a list that cannot be read and goes on', async () => {
    const log = vi.fn();
    const listVaults = vi.fn().mockRejectedValueOnce(new Error('gone')).mockResolvedValue([{ id: 'a' }]);
    const queue = shownVaultQueue({ listVaults }, log);
    const ran: string[] = [];
    queue('a', () => ran.push('first'));
    queue('a', () => ran.push('second'));
    queue('other', () => ran.push('foreign'));
    await settle();
    expect(ran).toEqual(['second']);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('gone'));
  });
});
