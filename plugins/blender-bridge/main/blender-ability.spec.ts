import { describe, expect, it } from 'vitest';
import type { AbilityAnswer, AbilityCall } from '../../../shared/plugin-api';
import { DEFAULT_PROJECT, type ProjectFile } from '../shared/project-file';
import { BlenderAbility, SCENE_CLOSED } from './blender-ability';
import type { SceneVerdict } from './project-context';
import type { ToolCaller } from './tool-runner';

const OPEN: SceneVerdict = { closed: false, private: false, files: [{ vaultId: 'v1', path: 'flat.blend' }] };
const PROJECT: ProjectFile = { ...DEFAULT_PROJECT, scene: 'Room', body: 'The sofa stands left.' };

/** The ability over a runner that answers `done`, with a scene whose marks a test sets. */
function rig() {
  const world = { holds: false, verdict: OPEN, offline: false, during: (_caller: ToolCaller): void => undefined, answer: 'done', ran: [] as { name: string; caller: ToolCaller }[] };
  const ability = new BlenderAbility({
    runner: { run: async (name, _args, caller) => (world.ran.push({ name, caller }), world.during(caller), world.answer) },
    blender: {
      instance: async () => {
        if (world.offline) {
          throw new Error('Couldn\u2019t connect to Blender at localhost:9876.');
        }
        return { id: 'i', version: '5.3.0', file: 'C:/v/flat.blend', private: world.holds };
      },
      sceneInfo: async () => ({ file: 'C:/v/flat.blend', active: 'Room' }),
    },
    project: { refresh: async () => undefined, vaultId: 'v1', projectFor: async () => ({ project: PROJECT, closed: false, private: false }), judgeScene: async () => world.verdict },
    text: (key) => key,
    openPanel: () => undefined,
  }).ability('Blender');
  const call = (over: Partial<AbilityCall> = {}): AbilityCall => ({ id: 'c', from: 'chat', foreign: [], workspaceId: 'w', vaultIds: ['v1'], mayReadPrivate: true, signal: new AbortController().signal, ...over });
  const run = async (name: string, over?: Partial<AbilityCall>): Promise<AbilityAnswer> => (await ability.tools!.find((tool) => tool.name === name)!.run({}, call(over))) as AbilityAnswer;
  return { world, ability, call, run };
}

describe('Blender in a chat: a scene that holds something Private', () => {
  it.each([
    ['by its mark', { holds: true }],
    ['by the folder its file lies in', { verdict: { ...OPEN, closed: true } }],
  ])('%s: a model that may not read it gets nothing, and nothing runs', async (_name, marks) => {
    const { world, ability, run, call } = rig();
    Object.assign(world, marks);
    for (const { name } of ability.tools!) {
      expect(await run(name, { mayReadPrivate: false })).toEqual({ text: SCENE_CLOSED, files: [], isError: true });
    }
    expect(world.ran).toEqual([]);
    expect(await ability.things!.tell!('flat.blend/Room', call({ mayReadPrivate: false }))).toMatchObject({ text: SCENE_CLOSED, files: OPEN.files });
  });

  it('that came in while the call ran: the answer stays here', async () => {
    const { world, run } = rig();
    world.during = () => void (world.holds = true);
    expect((await run('blender_look', { mayReadPrivate: false })).text).toBe(SCENE_CLOSED);
  });

  it('binds the chat of a model that may, also when the call failed, and every question is one of a bound chat', async () => {
    const { world, run } = rig();
    expect(await run('blender_props_get')).toEqual({ text: 'done', files: OPEN.files });
    world.holds = true;
    expect(await run('blender_props_get')).toMatchObject({ private: true });
    world.answer = 'Error: no';
    expect(await run('blender_execute')).toMatchObject({ text: 'Error: no', isError: true, private: true });
    expect(world.ran.map(({ caller }) => caller.bound)).toEqual([false, true, true]);
    world.holds = false;
    world.during = (caller) => caller.readPrivate();
    expect(await run('blender_run_script', { private: true })).toMatchObject({ private: true });
    expect(world.ran.at(-1)!.caller.bound).toBe(true);
  });
});

describe('Blender in a chat', () => {
  it('names what the answer holds: the picture with its file, text from others, the project', async () => {
    const { world, run } = rig();
    const bytes = new Uint8Array([1]);
    world.during = (caller) => (caller.shown?.({ bytes, source: 'render', at: '', path: 'proof/a.png' }), caller.readForeign?.(['Downloads']));
    expect(await run('blender_render_proof')).toEqual({ text: 'done', files: OPEN.files, foreign: ['Downloads'], picture: { bytes, name: 'blender_bridge.picture.name.render', file: { vaultId: 'v1', path: 'proof/a.png' } } });
    const info = await run('blender_scene_info');
    expect(info.text).toContain('The sofa stands left.');
    expect(info.files).toEqual([...OPEN.files, { vaultId: 'v1', path: '.drey/blender.md' }]);
  });

  it('leaves the notes at home for a page outside Drey, and the folder where the chat does not reach it', async () => {
    const { world, run } = rig();
    expect((await run('blender_scene_info', { away: true })).text).not.toContain('sofa');
    expect((await run('blender_scene_info', { vaultIds: [] })).text).not.toContain('sofa');
    world.ran.length = 0;
    expect(await run('blender_run_script', { vaultIds: [] })).toMatchObject({ isError: true });
    expect(world.ran).toEqual([]);
  });

  it('says that Blender is not connected, for the scene of the chat too, and which other one is open', async () => {
    const { world, ability, call, run } = rig();
    expect((await ability.things!.tell!('other.blend/Room', call()) as AbilityAnswer).text).toContain('Another scene is open in Blender now: "flat.blend/Room"');
    world.offline = true;
    await expect(run('blender_look')).rejects.toThrow('connect to Blender');
    expect(await ability.things!.tell!('flat.blend/Room', call())).toMatchObject({ text: expect.stringContaining('connect to Blender') as string });
  });

  it('asks itself in every tool that changes something', () => {
    const { ability } = rig();
    expect(ability.tools!.filter(({ does }) => does === 'reads').map(({ name }) => name)).toEqual(['blender_scene_info', 'blender_look', 'blender_props_get']);
    expect(ability.tools!.every(({ does, asksItself }) => (does === 'changes') === (asksItself === true))).toBe(true);
  });
});
