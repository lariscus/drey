import { afterEach, describe, expect, it, vi } from 'vitest';

const electron = vi.hoisted(() => ({ handlers: new Map<string, (event: unknown, ...args: never[]) => Promise<unknown>>() }));
vi.mock('electron', () => ({ ipcMain: { handle: (channel: string, handler: () => Promise<unknown>) => electron.handlers.set(channel, handler) } }));

import { IPC_CHANNELS } from '../../shared/ipc-api';
import { request, world } from '../change-steps/direct-write.fixture';
import { registerChangeStepsHandlers } from './change-steps-handlers';

const at = { vaultId: 'v', path: 'a.md' };
const call = (channel: string, ...args: unknown[]): Promise<unknown> => electron.handlers.get(channel)!({}, ...(args as never[]));

let close = (): void => undefined;
afterEach(() => close());

async function changed() {
  const w = world({ 'a.md': 'One.\n' });
  close = w.close;
  registerChangeStepsHandlers({ changeSteps: w.steps });
  await w.tools.call('vault_edit', { path: 'a.md', edits: [{ old_text: 'One.', new_text: 'Two.' }] }, request());
  const [step] = (await call(IPC_CHANNELS.changeStepsList, at)) as { id: string; before: string }[];
  return { w, step: step!, range: { first: step!.id, last: step!.id } };
}

describe('the steps of a note over IPC', () => {
  it('are listed, found by id, and taken back', async () => {
    const { w, step, range } = await changed();
    expect(step.before).toBe('One.\n');
    expect(await call(IPC_CHANNELS.changeStepsFind, step.id)).toEqual(at);
    expect(await call(IPC_CHANNELS.changeStepsFind, 'nowhere')).toBeNull();
    expect(await call(IPC_CHANNELS.changeStepsUndo, { ...at, range })).toEqual({ kind: 'done', unsaved: false });
    expect(w.text('a.md')).toBe('One.\n');
  });

  it('are forgotten with Done, and the note stays', async () => {
    const { w, range } = await changed();
    await call(IPC_CHANNELS.changeStepsFinish, at, range);
    expect(await call(IPC_CHANNELS.changeStepsList, at)).toEqual([]);
    expect(w.text('a.md')).toBe('Two.\n');
  });
});
