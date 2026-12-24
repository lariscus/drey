import { describe, expect, it } from 'vitest';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { Bridge } from './dom';
import { registerFilesMenu } from './files-menu';
import { handOverTicket } from './ticket';

const REQUEST = { id: 'q1', title: 'Fill light', description: 'Plan', imageBase64: null };

function rig(commands: readonly string[], answer = 'ok') {
  const ran: string[] = [];
  const toasts: { text: string; kind?: string }[] = [];
  const calls: [string, unknown][] = [];
  let items: (target: { type: string; path: string; vaultId: string }) => { label: string; run: () => unknown }[] = () => [];
  const api = {
    commands: { has: (id: string) => commands.includes(id), run: (id: string) => void ran.push(id) },
    ui: { toast: (toast: { text: string; kind?: string }) => void toasts.push(toast) },
    files: { registerContextMenuItems: (provider: typeof items) => ((items = provider), () => undefined) },
  } as unknown as DreyPluginApi;
  const bridge = { call: async (method: string, payload: unknown) => (calls.push([method, payload]), answer), on: () => () => undefined } as unknown as Bridge;
  return { api, bridge, ran, toasts, calls, items: (path: string) => items({ type: 'file', path, vaultId: 'v1' }) };
}
const t = ((key: string, params?: Record<string, string>) => `${key} ${params?.['message'] ?? ''}`.trim()) as never;

describe('handOverTicket', () => {
  it('runs Crew\'s command and reports the hand-over', () => {
    const { api, bridge, ran, toasts, calls } = rig(['tickets.createTicket']);
    handOverTicket(api, bridge, REQUEST);
    expect(ran).toEqual(['tickets.createTicket']);
    expect(calls).toEqual([['ticketDone', { id: 'q1', ok: true }]]);
    expect(toasts).toEqual([]);
  });

  it('tells the model that no ticket was made when Crew was switched off meanwhile', () => {
    const { api, bridge, ran, toasts, calls } = rig([]);
    handOverTicket(api, bridge, REQUEST);
    expect(ran).toEqual([]);
    expect(calls).toEqual([['ticketDone', { id: 'q1', ok: false }]]);
    expect(toasts).toEqual([]);
  });
});

describe('the Files menu', () => {
  it.each(['build.py', 'chair.glb'])('shows a refusal for %s as a failure, not as done', async (path) => {
    const { api, bridge, toasts, items } = rig([], 'Error: the add-on is too old.');
    registerFilesMenu(api, t, bridge);
    await items(path)[0]!.run();
    expect(toasts).toEqual([{ text: 'blender_bridge.toast.failed the add-on is too old.', kind: 'error' }]);
  });
});
