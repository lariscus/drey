import { beforeEach, describe, expect, it, vi } from 'vitest';

type Handler = (event: unknown, ...args: unknown[]) => unknown;
const handlers = new Map<string, Handler>();
const dialogAnswer = { canceled: false, filePaths: ['C:\\tools\\plantuml.jar'] };
const dialogCalls: { title?: string; filters?: unknown }[] = [];

vi.mock('electron', () => ({
  ipcMain: { handle: (channel: string, handler: Handler) => handlers.set(channel, handler) },
  dialog: {
    showOpenDialog: (opts: { title?: string; filters?: unknown }) => {
      dialogCalls.push(opts);
      return Promise.resolve(dialogAnswer);
    },
  },
}));
vi.mock('../focus', () => ({ refocusRenderer: () => undefined }));

import { IPC_CHANNELS } from '../../shared/ipc-api';
import type { PlantUmlRenderer } from '../plantuml';
import { registerPlantUmlHandlers } from './plantuml-handlers';

const calls: string[] = [];
const fake = {
  render: (id: string, source: string) => {
    calls.push(`render ${id} ${source}`);
    return Promise.resolve({ kind: 'svg', svg: '<svg/>' });
  },
  cancel: (id: string) => calls.push(`cancel ${id}`),
  status: () => ({ java: 'java', jar: null }),
} as unknown as PlantUmlRenderer;

beforeEach(() => {
  handlers.clear();
  calls.length = 0;
  dialogCalls.length = 0;
  registerPlantUmlHandlers({ plantuml: fake });
});

describe('PlantUML IPC (req-654c)', () => {
  it('routes render, cancel and status to the renderer', async () => {
    expect(await handlers.get(IPC_CHANNELS.plantumlRender)!({}, 'r1', 'A -> B')).toEqual({ kind: 'svg', svg: '<svg/>' });
    handlers.get(IPC_CHANNELS.plantumlCancel)!({}, 'r1');
    expect(calls).toEqual(['render r1 A -> B', 'cancel r1']);
    expect(handlers.get(IPC_CHANNELS.plantumlStatus)!({})).toEqual({ java: 'java', jar: null });
  });

  it('answers a malformed render with an error and never starts it', async () => {
    expect(await handlers.get(IPC_CHANNELS.plantumlRender)!({}, 7, null)).toEqual({ kind: 'error', message: 'bad request' });
    handlers.get(IPC_CHANNELS.plantumlCancel)!({}, { id: 1 });
    expect(calls).toEqual([]);
  });

  it('picks the jar with a .jar filter and returns the chosen path', async () => {
    expect(await handlers.get(IPC_CHANNELS.plantumlPick)!({}, 'jar')).toBe('C:\\tools\\plantuml.jar');
    expect(dialogCalls[0].filters).toEqual([{ name: 'plantuml.jar', extensions: ['jar'] }]);
    expect(dialogCalls[0].title).toBe('Select plantuml.jar');
  });
});
