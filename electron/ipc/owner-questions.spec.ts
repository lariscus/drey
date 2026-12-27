import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BrowserWindow } from 'electron';
import { IPC_CHANNELS } from '../../shared/ipc-api';
import { isAbortError } from '../../shared/abort';
import { McpWriteBridge } from './mcp-write-bridge';
import { ToolApprovalBridge } from './tool-approval-bridge';

const TOOL = { source: 'web', sourceName: 'Web fetch', tool: 'web_fetch', args: {} };
const WRITE = { path: 'a.md', before: 'a', after: 'b', mode: 'overwrite' as const };
const DAY = 24 * 60 * 60 * 1000;

class Contents extends EventEmitter {
  readonly sent: [string, unknown][] = [];
  gone = false;
  isDestroyed(): boolean {
    return this.gone;
  }
  send(channel: string, data: unknown): void {
    this.sent.push([channel, data]);
  }
}

/** Both questions keep the same rules: he answers when he comes back, and only his no is a no. */
describe.each([
  {
    name: 'a tool call',
    withdrawn: IPC_CHANNELS.toolsApprovalWithdrawn,
    make: (window: () => BrowserWindow | null) => {
      const bridge = new ToolApprovalBridge(window);
      return { ask: (signal?: AbortSignal) => bridge.request(TOOL, signal), ofProgram: () => bridge.request({ ...TOOL, program: 'Desk' }), answer: (yes: boolean) => bridge.resolveDecision(1, yes) };
    },
  },
  {
    name: 'a change of a note',
    withdrawn: IPC_CHANNELS.mcpWriteWithdrawn,
    make: (window: () => BrowserWindow | null) => {
      const bridge = new McpWriteBridge(window);
      return { ask: (signal?: AbortSignal) => bridge.requestConfirmation({ ...WRITE, origin: 'assistant' }, signal), ofProgram: () => bridge.requestConfirmation({ ...WRITE, program: null }), answer: (yes: boolean) => bridge.resolveDecision(1, yes) };
    },
  },
])('the question about $name', ({ make, withdrawn }) => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  const setup = () => {
    const contents = new Contents();
    return { contents, ...make(() => ({ webContents: contents }) as unknown as BrowserWindow) };
  };

  it('waits as long as he needs', async () => {
    const { ask, answer, contents } = setup();
    const asked = ask();
    await vi.advanceTimersByTimeAsync(DAY);
    expect(contents.sent).toHaveLength(1);
    answer(true);
    expect(await asked).toBe(true);
  });

  it('is a no only when he says no', async () => {
    const { ask, answer } = setup();
    const asked = ask();
    answer(false);
    expect(await asked).toBe(false);
  });

  it('goes with Stop, as a cancelled turn', async () => {
    const { ask, contents } = setup();
    const stop = new AbortController();
    const asked = ask(stop.signal).catch((error: unknown) => error);
    stop.abort();
    expect(isAbortError(await asked)).toBe(true);
    expect(contents.sent.at(-1)).toEqual([withdrawn, 1]);
  });

  it.each(['destroyed', 'render-process-gone', 'did-navigate'])('ends unanswered when the window goes (%s)', async (event) => {
    const { ask, contents } = setup();
    const asked = ask();
    contents.gone = event === 'destroyed';
    contents.emit(event);
    await expect(asked).rejects.toThrow('before the user answered, so nothing was done');
    expect(contents.eventNames()).toEqual([]);
  });

  it('is not put to anyone without a window, and says so', async () => {
    await expect(make(() => null).ask()).rejects.toThrow('could not be asked');
  });

  it('ends for a connected program after two minutes, and that is not told as a no', async () => {
    const { ofProgram, contents } = setup();
    const asked = ofProgram().catch((error: Error) => error.message);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(await asked).toContain('has not answered within two minutes');
    expect(contents.sent.at(-1)).toEqual([withdrawn, 1]);
  });

  it('an answered question is not taken back by a later Stop', async () => {
    const { ask, answer, contents } = setup();
    const stop = new AbortController();
    const asked = ask(stop.signal);
    answer(true);
    stop.abort();
    expect(await asked).toBe(true);
    expect(contents.sent).toHaveLength(1);
  });
});
