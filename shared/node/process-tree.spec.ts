import { describe, expect, it, vi } from 'vitest';
import { killTree, type KillSeam, type TreeChild } from './process-tree';

describe('killTree', () => {
  const seam = (windows: boolean, kill: KillSeam['kill'] = vi.fn()) => ({ windows, taskkill: vi.fn<KillSeam['taskkill']>(), kill });
  const child = (over: Partial<TreeChild> = {}): TreeChild => ({ pid: 42, exitCode: null, signalCode: null, kill: vi.fn(() => true), ...over });

  it('ends the whole group outside Windows, not only the child', () => {
    const posix = seam(false);
    killTree(child(), {}, posix);
    expect(posix.kill).toHaveBeenCalledWith(-42, 'SIGTERM');
  });

  it('falls back to the child itself when it leads no group', () => {
    const one = child();
    killTree(one, { signal: 'SIGKILL' }, seam(false, () => {
      throw new Error('ESRCH');
    }));
    expect(one.kill).toHaveBeenCalledWith('SIGKILL');
  });

  it('ends the tree on Windows, and the child alone when taskkill cannot be started', () => {
    const windows = seam(true);
    const one = child();
    killTree(one, {}, windows);
    expect(windows.taskkill.mock.calls[0]?.[0]).toEqual(['/pid', '42', '/T', '/F']);
    expect(one.kill).not.toHaveBeenCalled();
    windows.taskkill.mock.calls[0]?.[1]();
    expect(one.kill).toHaveBeenCalledWith('SIGTERM');
  });

  it('leaves a child that ended alone, unless its group is asked for', () => {
    const posix = seam(false);
    killTree(child({ exitCode: 0 }), {}, posix);
    killTree(child({ signalCode: 'SIGTERM' }), {}, posix);
    killTree(child({ pid: undefined }), { evenIfExited: true }, posix);
    expect(posix.kill).not.toHaveBeenCalled();
    killTree(child({ exitCode: 0 }), { evenIfExited: true }, posix);
    expect(posix.kill).toHaveBeenCalledWith(-42, 'SIGTERM');
  });
});
