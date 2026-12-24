import { describe, expect, it, vi } from 'vitest';
import { QuitWait } from './quit-wait';

describe('QuitWait', () => {
  const event = () => ({ preventDefault: vi.fn() });

  it('holds the quit until the last work is over, runs it once, and lets the second quit through', async () => {
    let done: () => void = () => undefined;
    const before = vi.fn(() => new Promise<void>((resolve) => (done = resolve)));
    const quit = vi.fn();
    const wait = new QuitWait(before, quit);
    const first = event();
    const again = event();
    wait.willQuit(first);
    wait.willQuit(again);
    expect([first.preventDefault, again.preventDefault].map((held) => held.mock.calls.length)).toEqual([1, 1]);
    expect(before).toHaveBeenCalledTimes(1);
    expect(quit).not.toHaveBeenCalled();
    done();
    await vi.waitFor(() => expect(quit).toHaveBeenCalledTimes(1));
    const last = event();
    wait.willQuit(last);
    expect(last.preventDefault).not.toHaveBeenCalled();
  });

  it('quits again only after the held quit is over, also when there was nothing to wait for', async () => {
    // Electron still takes itself for quitting while it tells of `will-quit` and while the promises settled in it run
    // on: a quit asked for then does nothing, and Drey would stay without a window.
    let quitting = false;
    let gone = false;
    const wait = new QuitWait(async () => undefined, () => quitting || askToQuit());
    function askToQuit(): void {
      quitting = true;
      const told = event();
      wait.willQuit(told);
      gone = told.preventDefault.mock.calls.length === 0;
      void Promise.resolve().then(async () => {
        for (let turn = 0; turn < 20; turn++) await Promise.resolve();
        quitting = false;
      });
    }
    askToQuit();
    await vi.waitFor(() => expect(gone).toBe(true));
  });

  it('quits also when the last work fails', async () => {
    const quit = vi.fn();
    new QuitWait(() => Promise.reject(new Error('no')), quit).willQuit(event());
    await vi.waitFor(() => expect(quit).toHaveBeenCalledTimes(1));
  });
});
