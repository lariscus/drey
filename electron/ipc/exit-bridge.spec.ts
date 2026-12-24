import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ BrowserWindow: class {} }));

import { IPC_CHANNELS } from '../../shared/ipc-api';
import { ExitBridge } from './exit-bridge';

/**
 * The exit bridge decides by the renderer's readiness (D-295): a renderer that never registered
 * its exit listener has no editor and so no unsaved text, and its window closes; a ready one is asked and waited for
 * without a limit.
 */
function bridgeWith(hasWindow = true): { bridge: ExitBridge; send: ReturnType<typeof vi.fn> } {
  const send = vi.fn();
  const window = hasWindow ? ({ webContents: { send } } as never) : null;
  return { bridge: new ExitBridge(() => window), send };
}

describe('ExitBridge', () => {
  it('answers discard at once while the renderer never got ready, and asks nothing', async () => {
    const { bridge, send } = bridgeWith();
    await expect(bridge.requestDecision()).resolves.toBe('discard');
    expect(send).not.toHaveBeenCalled();
  });

  it('answers discard when there is no window to ask', async () => {
    const { bridge } = bridgeWith(false);
    bridge.onRendererReady();
    await expect(bridge.requestDecision()).resolves.toBe('discard');
  });

  it('asks a ready renderer and waits for its answer, however long it takes', async () => {
    vi.useFakeTimers();
    try {
      const { bridge, send } = bridgeWith();
      bridge.onRendererReady();
      let decided: string | null = null;
      void bridge.requestDecision().then((decision) => {
        decided = decision;
      });
      expect(send).toHaveBeenCalledWith(IPC_CHANNELS.exitConfirmRequest, { id: 1 });

      await vi.advanceTimersByTimeAsync(10 * 60_000);
      expect(decided).toBeNull();

      bridge.resolveDecision(1, 'cancel');
      await vi.advanceTimersByTimeAsync(0);
      expect(decided).toBe('cancel');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a request before readiness is not replayed once the renderer gets ready', async () => {
    const { bridge, send } = bridgeWith();
    await bridge.requestDecision();
    bridge.onRendererReady();
    expect(send).not.toHaveBeenCalled();
  });

  it('answers discard for a page that goes while it is asked, and asks the next one only once it is ready', async () => {
    const { bridge, send } = bridgeWith();
    bridge.onRendererReady();
    const asked = bridge.requestDecision();
    bridge.onRendererGone();
    await expect(asked).resolves.toBe('discard');
    await expect(bridge.requestDecision()).resolves.toBe('discard');
    expect(send).toHaveBeenCalledTimes(1);

    bridge.onRendererReady();
    const next = bridge.requestDecision();
    expect(send).toHaveBeenLastCalledWith(IPC_CHANNELS.exitConfirmRequest, { id: 2 });
    bridge.resolveDecision(1, 'discard'); // a late answer of the page that went decides nothing
    bridge.resolveDecision(2, 'cancel');
    await expect(next).resolves.toBe('cancel');
  });
});
