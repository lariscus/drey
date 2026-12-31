import { describe, expect, it } from 'vitest';
import type { DreyPluginApi } from '../../../shared/plugin-api/renderer';
import type { Bridge } from './dom';
import { registerFilesMenu } from './files-menu';

function rig(answer: string) {
  const toasts: { text: string; kind?: string }[] = [];
  let items: (target: { type: string; path: string; vaultId: string }) => { label: string; run: () => unknown }[] = () => [];
  const api = {
    ui: { toast: (toast: { text: string; kind?: string }) => void toasts.push(toast) },
    files: { registerContextMenuItems: (provider: typeof items) => ((items = provider), () => undefined) },
  } as unknown as DreyPluginApi;
  const bridge = { call: async () => answer, on: () => () => undefined } as unknown as Bridge;
  return { api, bridge, toasts, items: (path: string) => items({ type: 'file', path, vaultId: 'v1' }) };
}
const t = ((key: string, params?: Record<string, string>) => `${key} ${params?.['message'] ?? ''}`.trim()) as never;

describe('the Files menu', () => {
  it.each(['build.py', 'chair.glb'])('shows a refusal for %s as a failure, not as done', async (path) => {
    const { api, bridge, toasts, items } = rig('Error: the add-on is too old.');
    registerFilesMenu(api, t, bridge);
    await items(path)[0]!.run();
    expect(toasts).toEqual([{ text: 'blender_bridge.toast.failed the add-on is too old.', kind: 'error' }]);
  });
});
