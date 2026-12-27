import { describe, expect, it } from 'vitest';
import { cancelledError, isAbortError } from '../../../shared/abort';
import { HAND_OVER_BOUND } from '../../../shared/vault-tools';
import { ApprovalPolicy, type ApprovalAnswer } from '../shared/approvals';
import { DEFAULT_PROJECT } from '../shared/project-file';
import type { ApprovedCode } from '../shared/python-instance';
import type { BlenderService } from './blender-service';
import { ImageStore } from './image-store';
import type { ProjectContext, ReadVerdict, VaultFile } from './project-context';
import { CONVERSATION_ENDED, ToolRunner, type ApprovalQuestion, type ToolCaller } from './tool-runner';

const OPEN: ReadVerdict = { closed: null, private: false };

/** A runner over one fake Blender (`instance`), whose files and their verdicts a test sets. */
function rig(answer: ApprovalAnswer = 'always') {
  const world = {
    instance: 'first',
    holdsPrivate: false,
    current: true,
    whileLooking: (): void => undefined,
    vaultId: 'v1',
    content: 'x = 1',
    verdict: OPEN,
    answer,
    asked: [] as ApprovalQuestion[],
    refusal: null as string | null,
    confirmed: [] as unknown[],
    set: [] as unknown[],
    ran: [] as ApprovedCode[],
    imported: [] as [string, boolean][],
    tickets: 0,
    judged: [] as [string, string, boolean][],
    bound: 0,
    whileAsking: (): void => undefined,
  };
  const blender = {
    address: 'localhost:9876',
    instance: async () => ({ id: world.instance, version: '5.3.0', private: world.holdsPrivate }),
    holdsPrivate: async () => world.holdsPrivate,
    look: async () => (world.whileLooking(), new Uint8Array([1])),
    runApproved: async (code: ApprovedCode) => {
      if (code.instance !== world.instance) {
        throw new Error('restarted');
      }
      world.ran.push(code);
      return '';
    },
    props: async () => ({ scene: 'Room', props: [{ name: 'height', type: 'float' }] }),
    setProp: async (_scene: string, name: string, value: unknown) => (world.set.push(value), { name, value }),
    importFile: async (path: string, _collection: string | null, isPrivate: boolean) => (world.imported.push([path, isPrivate]), { objects: ['Chair'] }),
  } as unknown as BlenderService;
  const project = {
    resolve: (path: string): VaultFile => ({ vaultId: world.vaultId, path, absolute: `C:/${world.vaultId}/${path}` }),
    judge: async (file: VaultFile, mayReadPrivate: boolean) => (world.judged.push([file.vaultId, file.path, mayReadPrivate]), world.verdict),
    readText: async () => world.content,
  } as unknown as ProjectContext;
  const images = new ImageStore();
  const runner = new ToolRunner(blender, project, images, new ApprovalPolicy(), {
    ask: async (question) => {
      world.asked.push(question);
      world.whileAsking();
      return world.answer;
    },
    makeTicket: async () => (world.tickets++, true),
    announce: () => undefined,
    privateAsks: async () => false,
    confirmPrivate: async () => true,
    confirmCall: async (call) => (world.confirmed.push(call), world.refusal),
  });
  const caller = (over: Partial<ToolCaller> = {}): ToolCaller => ({ bound: false, mayReadPrivate: false, project: DEFAULT_PROJECT, readPrivate: () => void world.bound++, current: () => world.current, ...over });
  const execute = (code: string, over?: Partial<ToolCaller>): Promise<string> => runner.run('blender_execute', { code }, caller(over));
  const script = (path = 'build.py', over?: Partial<ToolCaller>): Promise<string> => runner.run('blender_run_script', { path }, caller(over));
  const importModel = (over?: Partial<ToolCaller>): Promise<string> => runner.run('blender_import', { path: 'chair.glb' }, caller(over));
  const call = (name: string, args: Record<string, unknown> = {}, over?: Partial<ToolCaller>): Promise<string> => runner.run(name, args, caller(over));
  return { world, images, call, execute, script, importModel };
}

describe('ToolRunner: an approval holds for the Blender it was given for', () => {
  it('asks again when Blender was started anew, though no status check saw it', async () => {
    const { world, execute, script } = rig();
    await execute('x = 1');
    await execute('x = 2');
    await script();
    await script();
    expect(world.asked.map((question) => question.kind)).toEqual(['execute', 'script']);
    expect(world.asked[0]).toMatchObject({ blender: '5.3.0', code: 'x = 1' });
    world.instance = 'second';
    await execute('x = 3');
    await script();
    expect(world.asked.map((question) => question.kind)).toEqual(['execute', 'script', 'execute', 'script']);
  });

  it('runs nothing when Blender was started anew while the question stood', async () => {
    const { world, execute } = rig();
    world.whileAsking = () => void (world.instance = 'second');
    expect(await execute('x = 1')).toBe('Error: restarted');
    expect(world.ran).toEqual([]);
    world.whileAsking = () => undefined;
    await execute('x = 1');
    expect(world.asked).toHaveLength(2);
  });

  it('runs nothing the owner declined', async () => {
    const { world, execute, script } = rig('deny');
    expect(await execute('x = 1')).toMatch(/^Error: the owner declined/);
    expect(await script()).toMatch(/^Error: the owner declined/);
    expect(world.ran).toEqual([]);
  });
});

describe('ToolRunner: an approval of a script names its vault, path and content', () => {
  it('asks a changed script again, and one of the same name in another vault', async () => {
    const { world, script } = rig();
    await script();
    world.content = 'x = 2';
    await script();
    await script();
    expect(world.asked).toHaveLength(2);
    world.vaultId = 'v2';
    await script();
    expect(world.asked).toHaveLength(3);
    await script('other.py');
    expect(world.asked).toHaveLength(4);
  });

  it('runs the content the owner was asked about, not what the file holds by then', async () => {
    const { world, script } = rig();
    world.whileAsking = () => void (world.content = 'import shutil');
    await script();
    expect(world.ran).toEqual([{ instance: 'first', source: 'x = 1', file: 'C:/v1/build.py', private: false }]);
  });
});

describe('ToolRunner: every file it runs or imports is judged', () => {
  it('for the connection of the caller, and a closed one is neither asked, run nor imported', async () => {
    const { world, script, importModel } = rig();
    world.verdict = { closed: 'Error: "plans/" is private.', private: false };
    expect(await script()).toBe('Error: "plans/" is private.');
    expect(await importModel({ mayReadPrivate: true })).toBe('Error: "plans/" is private.');
    expect(world.judged).toEqual([
      ['v1', 'build.py', false],
      ['v1', 'chair.glb', true],
    ]);
    expect([world.asked, world.ran, world.imported]).toEqual([[], [], []]);
  });

  it('a Private one binds the conversation, and a Private script is asked every time', async () => {
    const { world, script, importModel } = rig();
    world.verdict = { closed: null, private: true };
    await script();
    await script();
    expect(world.asked.map((question) => question.privateRead)).toEqual([true, true]);
    expect(world.bound).toBe(2);
    await importModel();
    expect(world.bound).toBe(3);
    world.answer = 'deny';
    await script();
    expect(world.bound).toBe(3);
  });

  it('asks execute and an allowed script again once the conversation is bound, with the Private tag', async () => {
    const { world, execute, script } = rig();
    await execute('x = 1');
    await script();
    await execute('x = 3', { bound: true });
    await script('build.py', { bound: true });
    expect(world.asked.map((question) => [question.kind, question.privateRead])).toEqual([
      ['execute', false],
      ['script', false],
      ['execute', true],
      ['script', true],
    ]);
  });
});

describe('ToolRunner: text from others (ADR-0152)', () => {
  it('asks for code every time, names the source, and hears of a script in a marked folder', async () => {
    const { world, execute, script } = rig();
    const read: (readonly string[])[] = [];
    await execute('x = 1');
    await execute('x = 2');
    await execute('x = 3', { foreign: ['example.org'] });
    await execute('x = 4', { foreign: ['example.org'] });
    world.verdict = { closed: null, private: false, foreign: 'Notes/downloads' };
    await script('build.py', { readForeign: (sources) => void read.push(sources) });
    expect(world.asked.map((question) => question.foreign)).toEqual([[], ['example.org'], ['example.org'], ['Notes/downloads']]);
    expect(read).toEqual([['Notes/downloads']]);
    expect(world.asked.at(-1)!.code).toBe('x = 1');
  });

  it('hears of a model from a marked folder', async () => {
    const { world, importModel } = rig();
    const read: (readonly string[])[] = [];
    world.verdict = { closed: null, private: false, foreign: 'Notes/downloads' };
    await importModel({ readForeign: (sources) => void read.push(sources) });
    expect(read).toEqual([['Notes/downloads']]);
  });

  it('asks with the whole text before work goes to Crew and before a property changes; declined, nothing happens', async () => {
    const { world, call } = rig();
    const after = { foreign: ['example.org'] };
    const ticket = { title: 'T', plan: 'Do it', deliverables: 'A chair' };
    world.refusal = 'Error: declined';
    expect(await call('blender_make_ticket', ticket, after)).toBe('Error: declined');
    expect(await call('blender_set_prop', { name: 'height', value: 2 }, after)).toBe('Error: declined');
    expect([world.tickets, world.set]).toEqual([0, []]);
    expect(world.confirmed).toEqual([
      { tool: 'blender_make_ticket', args: { title: 'T', description: 'Do it\n\n### Deliverables\n\nA chair', picture: 'none' }, foreign: ['example.org'] },
      { tool: 'blender_set_prop', args: { scene: 'Room', name: 'height', value: 2 }, foreign: ['example.org'] },
    ]);
    world.refusal = null;
    await call('blender_make_ticket', ticket, after);
    await call('blender_set_prop', { name: 'height', value: 2 });
    expect([world.tickets, world.set, world.confirmed.length]).toEqual([1, [2], 3]);
  });
});

describe('ToolRunner: what is Private is marked where it goes', () => {
  it('in Blender, for a Private file and for code of a bound conversation', async () => {
    const { world, execute, script, importModel } = rig('once');
    await execute('x = 1');
    await execute('x = 1', { bound: true });
    await script('build.py', { bound: true });
    await importModel();
    world.verdict = { closed: null, private: true };
    await script();
    await importModel();
    expect(world.ran.map((code) => code.private)).toEqual([false, true, true, true]);
    expect(world.imported.map(([, isPrivate]) => isPrivate)).toEqual([false, true]);
  });

  it('on a picture of such a Blender or of a bound conversation, and no ticket takes it', async () => {
    const { world, images, call } = rig();
    const ticket = (over?: Partial<ToolCaller>): Promise<string> => call('blender_make_ticket', { title: 'T', plan: 'P' }, over);
    await call('blender_look');
    expect(images.current?.private).toBe(false);
    expect(await ticket()).toMatch(/was handed to the Crew plugin/);
    expect(await ticket({ bound: true })).toBe(HAND_OVER_BOUND);
    await call('blender_look', {}, { bound: true });
    expect(images.current?.private).toBe(true);
    world.holdsPrivate = true;
    await call('blender_look');
    expect(images.current?.private).toBe(true);
    expect(await ticket()).toBe(HAND_OVER_BOUND);
    expect(world.tickets).toBe(1);
  });
});

describe('ToolRunner: a call of a conversation that ended', () => {
  it('leaves no picture, and runs nothing though the owner still allows it', async () => {
    const { world, images, call, execute, script } = rig('once');
    world.whileLooking = () => void (world.current = false);
    expect(await call('blender_look')).toBe(CONVERSATION_ENDED);
    expect(images.current).toBeNull();
    world.current = true;
    world.whileAsking = () => void (world.current = false);
    expect(await execute('x = 1')).toBe(CONVERSATION_ENDED);
    world.current = true;
    expect(await script()).toBe(CONVERSATION_ENDED);
    expect(world.ran).toEqual([]);
  });
});

describe('ToolRunner: Stop ends the question of a call', () => {
  /** Every question waits until its turn is stopped. */
  function waiting(privateAsks: boolean) {
    const until = (signal?: AbortSignal): Promise<never> => new Promise((_resolve, reject) => signal?.addEventListener('abort', () => reject(cancelledError()), { once: true }));
    const done: string[] = [];
    const blender = { address: 'a', instance: async () => ({ id: 'i', version: '5' }), holdsPrivate: async () => false, props: async () => ({ scene: 'Room', props: [{ name: 'height', type: 'float' }] }), setProp: async () => void done.push('set'), runApproved: async () => void done.push('ran'), render: async () => void done.push('rendered') } as unknown as BlenderService;
    const project = { proofTarget: () => ({ vaultId: 'v1', path: 'r.png', absolute: 'C:/r.png' }) } as unknown as ProjectContext;
    const runner = new ToolRunner(blender, project, new ImageStore(), new ApprovalPolicy(), {
      ask: (_question, signal) => until(signal),
      makeTicket: async () => (done.push('ticket'), true),
      announce: () => undefined,
      privateAsks: async () => privateAsks,
      confirmPrivate: (_file, signal) => until(signal),
      confirmCall: ({ signal }) => until(signal),
    });
    return { runner, done };
  }

  it.each([
    ['blender_execute', { code: 'x = 1' }, {}],
    ['blender_set_prop', { name: 'height', value: 2 }, { foreign: ['example.org'] }],
    ['blender_render_proof', {}, { bound: true }],
  ])('%s is cancelled, not declined, and nothing ran', async (name, args, over) => {
    const { runner, done } = waiting(true);
    const stop = new AbortController();
    const caller: ToolCaller = { bound: false, mayReadPrivate: true, project: DEFAULT_PROJECT, readPrivate: () => undefined, current: () => true, signal: stop.signal, ...over };
    const answer = runner.run(name, args, caller).catch((error: unknown) => error);
    await new Promise((resolve) => setImmediate(resolve));
    stop.abort();
    expect(isAbortError(await answer)).toBe(true);
    expect(done).toEqual([]);
  });
});
