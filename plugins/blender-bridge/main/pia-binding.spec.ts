import { describe, expect, it, vi } from 'vitest';
import type { ChatMessage, LlmChatResult } from '../../../shared/llm';
import type { CompanionLayersProvider, CompanionTurnView } from '../../../shared/plugin-api';
import { DEFAULT_PROJECT } from '../shared/project-file';
import { ImageStore, type BlenderPicture } from './image-store';
import { HAND_OVER_BOUND } from '../../../shared/vault-tools';
import { PROPOSE_BOUND, SCENE_CLOSED, ThreadBinding } from './pia-binding';
import { PiaTurnHost, type TurnPorts } from './pia-turn';
import { CONVERSATION_ENDED, type ToolCaller } from './tool-runner';

type Call = { messages: readonly ChatMessage[]; options: Record<string, unknown> };

/** One host whose first call reads a Private file (`vaultToolsReadPrivate`) and then asks `propose`. */
function rig(flagged: { value: boolean }) {
  const calls: Call[] = [];
  const cancelled: string[] = [];
  const proposed: string[] = [];
  const provider = {
    tools: [{ name: 'propose', description: '', parameters: {} }],
    layers: async (_view?: CompanionTurnView) => [{ id: 'identity', group: 'identity', text: 'You are Pia.' }],
    call: async (name: string) => (proposed.push(name), 'proposed'),
  } as unknown as CompanionLayersProvider;
  const ports: TurnPorts = {
    chat: async (messages, options) => {
      calls.push({ messages, options });
      if (calls.length === 1) {
        (options['vaultToolsReadPrivate'] as () => void)();
        const answer = await (options['onToolCall'] as (n: string, a: string) => Promise<string>)('propose', '{"line":"x"}');
        return { text: answer, toolTrace: [] } as LlmChatResult;
      }
      return { text: 'Done.' } as LlmChatResult;
    },
    cancel: (taskId) => void cancelled.push(taskId),
    scenePrivate: async () => false,
    capabilities: () => ({ tools: true, streaming: true, sessions: false, modelListing: false, imageAttachments: false }),
    companion: () => provider,
    project: async () => ({ project: DEFAULT_PROJECT, closed: false, private: false }),
    vaultId: () => 'v1',
    readsPrivate: () => flagged.value,
    contextWindow: () => Promise.resolve(32_000),
    runBlenderTool: () => Promise.resolve('ok'),
    changed: () => undefined,
    text: (key) => key,
    connection: () => ({ provider: 'anthropic', model: 'm', local: false }),
    offered: () => [],
    keep: async () => undefined,
  };
  const images = new ImageStore();
  return { host: new PiaTurnHost(ports, images), ports, images, calls, cancelled, proposed };
}

describe('PiaTurnHost — ADR-0141 binding', () => {
  it('a Private read binds the thread: propose is refused, and the next unflagged turn calls no model', async () => {
    const flagged = { value: true };
    const { host, calls, proposed } = rig(flagged);
    await host.send('Read the private note.');
    expect(proposed).toEqual([]);
    expect(host.state().entries.at(-1)?.text).toBe(PROPOSE_BOUND);
    flagged.value = false;
    const state = await host.send('And now?');
    expect(calls).toHaveLength(1);
    expect(state.notice).toBe('bound');
  });

  it('D-293: tells the base whether its thread read Private; a thread that is over is gone', async () => {
    const { host } = rig({ value: true });
    const first = host.state().id;
    expect(host.privacyOf(first)).toBe('open');
    await host.send('Read the private note.');
    expect(host.privacyOf(first)).toBe('private');
    const second = host.reset().id;
    expect([host.privacyOf(first), host.privacyOf(second)]).toEqual(['gone', 'open']);
  });

  it('D-293: a message for another thread, or while a turn runs, is refused; a turn that outlives its thread leaves the next one alone', async () => {
    const { host, calls } = rig({ value: true });
    const first = host.state().id;
    const running = host.send('Read the private note.', first);
    await expect(host.send('More.', first)).rejects.toThrow('busy');
    const second = host.reset().id;
    await expect(host.send('For the first.', first)).rejects.toThrow('left');
    await running;
    expect([host.state().id, host.state().entries, host.privacyOf(second)]).toEqual([second, [], 'open']);
    await host.send('For the second.', second);
    expect(JSON.stringify(calls.at(-1)!.messages)).not.toContain('private note');
  });

  it('a flagged connection continues a bound thread; a new thread starts unbound', async () => {
    const flagged = { value: true };
    const { host, calls } = rig(flagged);
    await host.send('Read the private note.');
    await host.send('Go on.');
    expect(calls).toHaveLength(2);
    // Rule 3: the bound thread's next call asks before it writes outside Private (`vaultToolsBound`).
    expect((calls[0]!.options['vaultToolsBound'] as () => boolean)()).toBe(true);
    flagged.value = false;
    host.reset();
    await host.send('Fresh start.');
    expect(calls).toHaveLength(3);
    expect((calls[2]!.options['vaultToolsBound'] as () => boolean)()).toBe(false);
  });

  it('passes the journal a readPrivate that binds the thread', async () => {
    const flagged = { value: false };
    const { host, calls } = rig(flagged);
    const views: CompanionTurnView[] = [];
    (host as unknown as { ports: TurnPorts }).ports.companion = () =>
      ({ tools: [], layers: async (view?: CompanionTurnView) => (views.push(view ?? {}), []), call: async () => '' }) as unknown as CompanionLayersProvider;
    (host as unknown as { ports: TurnPorts }).ports.chat = async (messages, options) => (calls.push({ messages, options }), views[0]?.readPrivate?.(), { text: 'Read.' } as LlmChatResult);
    flagged.value = true;
    await host.send('Read my journal.');
    flagged.value = false;
    await host.send('Again.');
    expect(calls).toHaveLength(1);
  });
});

describe('PiaTurnHost and the project file', () => {
  /** A host on a project file with this verdict; the model answers and may first change the connection's flag. */
  function projectRig(verdict: { closed: boolean; private: boolean }, during: (options: Record<string, unknown>) => Promise<void> | void = () => undefined) {
    const flagged = { value: true };
    const { host, calls } = rig(flagged);
    const asked: boolean[] = [];
    const ports = (host as unknown as { ports: TurnPorts }).ports;
    ports.project = async (mayReadPrivate) => (asked.push(mayReadPrivate), { project: { ...DEFAULT_PROJECT, body: verdict.closed ? '' : 'Room notes.' }, ...verdict });
    ports.chat = async (messages, options) => (calls.push({ messages, options }), await during(options), { text: 'Done.' } as LlmChatResult);
    return { host, calls, flagged, asked, ports };
  }

  it('asks for it as the turn\'s connection reads, and a closed one leaves the prompt with a notice', async () => {
    const { host, calls, flagged, asked } = projectRig({ closed: true, private: false });
    flagged.value = false;
    const state = await host.send('Hello.');
    expect(asked).toEqual([false]);
    expect(calls[0]!.messages[0]!.content).toContain('closed to this connection');
    expect(state.notice).toBe('projectClosed');
  });

  it('a Private one binds the conversation', async () => {
    const { host, calls, flagged } = projectRig({ closed: false, private: true });
    await host.send('Hello.');
    expect(calls[0]!.messages[0]!.content).toContain('Room notes.');
    flagged.value = false;
    expect((await host.send('And now?')).notice).toBe('bound');
    expect(calls).toHaveLength(1);
  });

  it('a file of a Private folder the owner sent into Blender binds it too', async () => {
    const { host, calls, flagged } = projectRig({ closed: false, private: false });
    host.bind();
    flagged.value = false;
    expect((await host.send('What do you see?')).notice).toBe('bound');
    expect(calls).toHaveLength(0);
  });

  it('a bound turn makes no further call once Settings hold a connection without the flag', async () => {
    const pictures = new ImageStore();
    const { host, calls, flagged, ports } = projectRig({ closed: false, private: true }, () => {
      flagged.value = false;
      pictures.put({ base64: 'AAAA', mediaType: 'image/png', source: 'viewport', at: new Date().toISOString(), path: null, private: false });
    });
    ports.capabilities = () => ({ tools: true, streaming: true, sessions: false, modelListing: false, imageAttachments: true });
    (host as unknown as { images: ImageStore }).images = pictures;
    expect((await host.send('Look.')).notice).toBe('bound');
    expect(calls).toHaveLength(1);
  });

  it('gives a tool the connection it was called on and a way to bind the conversation', async () => {
    const { host, flagged, ports } = projectRig({ closed: false, private: false }, async (options) => {
      await (options['onToolCall'] as (n: string, a: string) => Promise<string>)('blender_import', '{"path":"private/x.glb"}');
    });
    const callers: ToolCaller[] = [];
    ports.runBlenderTool = async (_name, _args, caller) => (callers.push(caller), caller.readPrivate(), 'ok');
    await host.send('Import it.');
    expect(callers[0]).toMatchObject({ bound: false, mayReadPrivate: true, project: { body: 'Room notes.' } });
    flagged.value = false;
    expect((await host.send('And now?')).notice).toBe('bound');
  });
});

/** A host on a connection that sees pictures; `chat` is the model. */
function seeingRig(chat: (options: Record<string, unknown>, images: ImageStore) => Promise<string> | string) {
  const flagged = { value: true };
  const parts = rig(flagged);
  const scene = { private: false };
  parts.ports.capabilities = () => ({ tools: true, streaming: true, sessions: false, modelListing: false, imageAttachments: true });
  parts.ports.scenePrivate = async () => scene.private;
  parts.ports.chat = async (messages, options) => (parts.calls.push({ messages, options }), { text: await chat(options, parts.images) } as LlmChatResult);
  const picture = (isPrivate: boolean): BlenderPicture => ({ base64: 'AAAA', mediaType: 'image/png', source: 'viewport', at: '', path: null, private: isPrivate });
  return { ...parts, flagged, scene, picture };
}
const tool = (options: Record<string, unknown>, name: string): Promise<string> => (options['onToolCall'] as (n: string, a: string) => Promise<string>)(name, '{}');

describe('PiaTurnHost: what is Private outlives the conversation', () => {
  it('New thread leaves no picture of the old one behind', async () => {
    const { host, images, calls, flagged, picture } = seeingRig(() => 'Hi.');
    images.put(picture(true));
    host.reset();
    expect(images.current).toBeNull();
    flagged.value = false;
    await host.send('Hello.');
    expect(calls[0]!.options['attachments']).toBeUndefined();
  });

  it('a Blender that holds something Private binds every new thread and says why; a restarted one does not', async () => {
    const { host, scene, calls, flagged } = seeingRig(() => 'Hi.');
    scene.private = true;
    expect((await host.send('Hello.')).notice).toBe('scenePrivate');
    expect((calls[0]!.options['vaultToolsBound'] as () => boolean)()).toBe(true);
    host.reset();
    flagged.value = false;
    expect((await host.send('Hello.')).notice).toBe('scenePrivate');
    expect(calls).toHaveLength(1);
    scene.private = false;
    expect((await host.send('Hello.')).notice).toBeNull();
    expect(calls).toHaveLength(2);
  });

  it('asks again before each tool, and an unanswered question runs none', async () => {
    const answers: string[] = [];
    const ran: string[] = [];
    const { host, ports, scene, flagged } = seeingRig(async (options) => {
      scene.private = true;
      answers.push(await tool(options, 'blender_look'));
      ports.scenePrivate = () => Promise.reject(new Error('busy'));
      answers.push(await tool(options, 'blender_scene_info'));
      return 'Hi.';
    });
    ports.runBlenderTool = async (name) => (ran.push(name), 'ok');
    flagged.value = false;
    await host.send('Look.');
    expect(answers).toEqual([SCENE_CLOSED, 'Error: busy']);
    expect(ran).toEqual([]);
  });

  it('a Private picture of a Blender that is gone goes to no connection without the flag, and binds with it', async () => {
    const { host, images, calls, flagged, picture } = seeingRig(() => 'Hi.');
    flagged.value = false;
    images.put(picture(true));
    await host.send('Look.');
    expect(calls[0]!.options['attachments']).toBeUndefined();
    flagged.value = true;
    images.put(picture(true));
    await host.send('Look.');
    expect(calls[1]!.options['attachments']).toHaveLength(1);
    flagged.value = false;
    expect((await host.send('And now?')).notice).toBe('bound');
  });
});

describe('PiaTurnHost: New thread during a turn', () => {
  it('stops the old turn, whose answer, tools, pictures and binding stay out of the new thread', async () => {
    let finish: () => void = () => undefined;
    const late: string[] = [];
    const { host, images, calls, cancelled, picture } = seeingRig(async (options) => {
      if (calls.length > 1) {
        return 'New answer.';
      }
      await new Promise<void>((resolve) => (finish = resolve));
      late.push(await tool(options, 'blender_look'));
      (options['vaultToolsReadPrivate'] as () => void)();
      return 'Old answer.';
    });
    const old = host.send('Old question.');
    await vi.waitFor(() => expect(calls).toHaveLength(1));
    expect(host.reset()).toMatchObject({ entries: [], busy: false });
    expect(cancelled).toEqual([calls[0]!.options['taskId']]);
    images.put(picture(false));
    finish();
    await old;
    expect(late).toEqual([CONVERSATION_ENDED]);
    expect(host.state()).toMatchObject({ entries: [], notice: null, busy: false });
    // The new thread's picture was not counted as sent by the old turn.
    expect(images.unsent).not.toBeNull();
    const state = await host.send('New question.');
    expect(state.entries.map((entry) => entry.text)).toEqual(['New question.', 'New answer.']);
    expect(JSON.stringify(calls[1]!.messages)).not.toContain('Old');
    expect((calls[1]!.options['vaultToolsBound'] as () => boolean)()).toBe(false);
  });
});

describe('ThreadBinding — the crew', () => {
  it('a bound thread hands no ticket to the crew, with the Assistant\'s reason; an unbound one may', () => {
    const binding = new ThreadBinding();
    expect(binding.toolRefusal('blender_make_ticket')).toBeNull();
    binding.mark();
    expect(binding.toolRefusal('blender_make_ticket')).toBe(HAND_OVER_BOUND);
    expect(binding.toolRefusal('blender_look')).toBeNull();
  });
});
