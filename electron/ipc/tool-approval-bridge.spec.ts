import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BrowserWindow } from 'electron';
import { IPC_CHANNELS } from '../../shared/ipc-api';

vi.mock('electron', () => ({ BrowserWindow: class {} }));

import { ToolApprovalBridge } from './tool-approval-bridge';

const ASK = { source: 'web', sourceName: 'Web fetch', tool: 'web_fetch', args: {} };

/** A question nobody waits for any more leaves the window: after Stop, and when no answer came in time. */
describe('ToolApprovalBridge', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const setup = () => {
    const sent: [string, unknown][] = [];
    const webContents = { isDestroyed: () => false, send: (channel: string, data: unknown) => void sent.push([channel, data]) };
    return { sent, bridge: new ToolApprovalBridge(() => ({ webContents }) as unknown as BrowserWindow) };
  };

  it('takes the question back on Stop', async () => {
    const { sent, bridge } = setup();
    const stop = new AbortController();
    const answer = bridge.request(ASK, stop.signal);
    stop.abort();
    expect(await answer).toBe(false);
    expect(sent.at(-1)).toEqual([IPC_CHANNELS.toolsApprovalWithdrawn, 1]);
  });

  it('takes it back when no answer came in time', async () => {
    const { sent, bridge } = setup();
    const answer = bridge.request(ASK);
    vi.advanceTimersByTime(120_000);
    expect(await answer).toBe(false);
    expect(sent.at(-1)).toEqual([IPC_CHANNELS.toolsApprovalWithdrawn, 1]);
  });

  it('an answered question is not taken back by a later Stop', async () => {
    const { sent, bridge } = setup();
    const stop = new AbortController();
    const answer = bridge.request(ASK, stop.signal);
    bridge.resolveDecision(1, true);
    stop.abort();
    vi.advanceTimersByTime(120_000);
    expect(await answer).toBe(true);
    expect(sent).toHaveLength(1);
  });
});
