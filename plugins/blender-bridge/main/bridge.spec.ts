import { describe, expect, it } from 'vitest';
import type { ApprovalRequest } from '../shared/ipc';
import { DEFAULT_PROJECT } from '../shared/project-file';
import { RESULT_MARK } from '../shared/python';
import { BlenderBridge, type BridgePorts } from './bridge';
import type { ProjectContext } from './project-context';

const CAPABILITIES = ['get_addon_info', 'get_scene_info', 'get_viewport_screenshot', 'execute_code'];

/** A bridge whose Blender answers every program and whose window answers every approval with `answer`. */
function rig(answer: unknown) {
  const asked: ApprovalRequest[] = [];
  const connector = {
    address: 'localhost:9876',
    call: async (command: string) =>
      command === 'get_addon_info'
        ? { ok: true, result: { name: 'MCP for Blender', addon_version: [2, 0], protocol_version: 16, blender_version: '5.3.0', capabilities: CAPABILITIES } }
        : { ok: true, result: { result: `${RESULT_MARK}{"id": "a", "version": "5.3.0", "private": false, "other": false, "output": "", "exit": null}` } },
  };
  const project = {
    connectorNow: () => connector,
    resolve: (path: string) => ({ vaultId: 'v1', path, absolute: `C:/v/${path}` }),
    judge: async () => ({ closed: null, private: false }),
    readText: async () => 'x = 1',
  } as unknown as ProjectContext;
  const ports: Pick<BridgePorts, 'emit' | 'watchWindow' | 'text'> = {
    emit: (event, data) => {
      if (event === 'approval') {
        asked.push(data as ApprovalRequest);
        bridge.answer((data as ApprovalRequest).id, answer);
      }
    },
    watchWindow: () => () => undefined,
    text: (key) => key,
  };
  const bridge: BlenderBridge = new BlenderBridge(project, ports as BridgePorts);
  const caller = { bound: false, mayReadPrivate: true, project: DEFAULT_PROJECT, readPrivate: () => undefined, current: () => true };
  const execute = (bound = false): Promise<string> => bridge.runner.run('blender_execute', { code: 'x = 1' }, { ...caller, bound });
  const script = (): Promise<string> => bridge.runner.run('blender_run_script', { path: 'a.py' }, caller);
  return { asked, execute, script, bridge };
}

describe('BlenderBridge: an answer counts only for a question that offers it', () => {
  it('takes Always allow for code, not for a script nor in a bound conversation', async () => {
    const { asked, execute, script } = rig('always');
    expect(await script()).toMatch(/^Error: the owner declined/);
    expect(await execute(true)).toMatch(/^Error: the owner declined/);
    expect(await execute()).toBe('The code ran and printed nothing.');
    await execute();
    expect(asked).toHaveLength(3);
  });

  it.each(['yes', true, undefined])('takes %j for a denial', async (answer) => {
    const { execute, script } = rig(answer);
    expect(await execute()).toMatch(/^Error: the owner declined/);
    expect(await script()).toMatch(/^Error: the owner declined/);
  });
});

describe('BlenderBridge: only a picture meant for the question goes to Pia', () => {
  const panelRig = () => {
    const { bridge } = rig('deny');
    Object.assign(bridge.blender, { look: async () => new Uint8Array([1]), holdsPrivate: async () => false });
    return bridge;
  };

  it('a picture the panel takes is shown and is not one for Pia', async () => {
    const bridge = panelRig();
    expect(await bridge.look()).toMatchObject({ source: 'viewport', unsent: false });
    expect(bridge.images.unsent).toBeNull();
  });

  it('a dropped screenshot still waits after the next live picture, and the strip still names it', async () => {
    const bridge = panelRig();
    bridge.dropPicture('BBBB', 'image/png');
    const view = await bridge.look();
    expect(view).toMatchObject({ source: 'viewport', unsent: false, waiting: { source: 'dropped', unsent: true } });
    expect(bridge.images.unsent?.base64).toBe('BBBB');
    bridge.images.markSent();
    expect(await bridge.look()).not.toHaveProperty('waiting');
  });
});
