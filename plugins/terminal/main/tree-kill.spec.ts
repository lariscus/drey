import { describe, expect, it } from 'vitest';
import { killProcessTree, killProcessTreeNow } from './tree-kill';

describe('ending a process tree on Windows', () => {
  it('passes on why it failed, and is content with a process that is gone already', async () => {
    const asked: string[][] = [];
    const failing = async (args: readonly string[]) => (asked.push([...args]), { code: 1, detail: 'Access is denied.' });
    expect(await killProcessTree(42, 'win32', failing)).toBe('Access is denied.');
    expect(asked).toEqual([['/PID', '42', '/T', '/F']]);
    expect(await killProcessTree(42, 'win32', async () => ({ code: 0, detail: '' }))).toBeNull();
    expect(await killProcessTree(42, 'win32', async () => ({ code: 128, detail: 'not found' }))).toBeNull();
  });

  it('asks nobody about a pid that is none', async () => {
    expect(await killProcessTree(0, 'win32', () => Promise.reject(new Error('asked')))).toBeNull();
    expect(killProcessTreeNow(0, 'win32')).toBeNull();
  });
});
