import { createServer, type Server, type Socket } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import type { ChatMessage, LlmChatResult } from '../../../shared/llm';
import { RESULT_MARK } from '../shared/python';
import { BLENDER_TOOLS, TOOL } from '../shared/tools';
import { SEED_IDENTITY } from '../../../packages/companion/src';
import { BlenderService, type BlenderWords } from './blender-service';
import { ConnectorError, McpForBlenderConnector } from './connector';
import { ImageStore } from './image-store';
import { PiaTurnHost, type TurnPorts } from './pia-turn';
import { isThisComputer } from './this-computer';
import { DEFAULT_PROJECT } from '../shared/project-file';

const WORDS: BlenderWords = {
  unusable: (status) => `${status.state} ${status.state === 'offline' ? status.reason : status.compatibility.kind}`,
  restarted: () => 'restarted',
  elsewhere: (address) => `elsewhere ${address}`,
  exited: (code) => `exited ${code}`,
  noPicture: (address) => `no picture ${address}`,
};
const CAPABILITIES = ['get_addon_info', 'get_scene_info', 'get_viewport_screenshot', 'execute_code'];
const handshake = (over: Record<string, unknown> = {}): unknown => ({ status: 'success', result: { name: 'MCP for Blender', addon_version: [2, 0], protocol_version: 16, blender_version: '5.3.0', capabilities: CAPABILITIES, ...over } });

let server: Server | null = null;
const sockets = new Set<Socket>();

function track(s: Server): Server {
  s.on('connection', (socket: Socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  return s;
}

afterEach(async () => {
  for (const socket of sockets) {
    socket.destroy();
  }
  const current = server;
  server = null;
  await new Promise<void>((resolve) => (current === null ? resolve() : current.close(() => resolve())));
});

/** A fake add-on: answers each request with `reply(request)`, written in two chunks as a real socket may. */
function fakeAddon(reply: (request: { type: string; params: Record<string, unknown> }) => unknown): Promise<number> {
  return new Promise((resolve) => {
    server = track(createServer((socket) => {
      let buffer = '';
      socket.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        try {
          const request = JSON.parse(buffer) as { type: string; params: Record<string, unknown> };
          buffer = '';
          const text = JSON.stringify(reply(request));
          socket.write(text.slice(0, 5));
          setTimeout(() => socket.write(text.slice(5)), 5);
        } catch {
          // more to come
        }
      });
    }));
    server.listen(0, '127.0.0.1', () => resolve((server!.address() as { port: number }).port));
  });
}

describe('McpForBlenderConnector and BlenderService against a fake add-on', () => {
  it('handshakes, runs Python and reads the result line', async () => {
    const port = await fakeAddon((req) => {
      if (req.type === 'get_addon_info') {
        return handshake();
      }
      return { status: 'success', result: { executed: true, result: `log\n${RESULT_MARK}{"active":"Scene","scenes":[]}\n` } };
    });
    const service = new BlenderService(() => new McpForBlenderConnector('127.0.0.1', port), WORDS);
    const status = await service.status();
    expect(status).toMatchObject({ state: 'connected', compatibility: { kind: 'tested' } });
    expect(await service.sceneInfo()).toEqual({ active: 'Scene', scenes: [] });
  });

  it('reports a Python error readably and an empty port as offline', async () => {
    const port = await fakeAddon((req) => (req.type === 'get_addon_info' ? handshake() : { status: 'error', message: JSON.stringify({ exception_type: 'NameError', message: "name 'x' is not defined", traceback: "NameError: name 'x' is not defined" }) }));
    const service = new BlenderService(() => new McpForBlenderConnector('127.0.0.1', port), WORDS);
    await expect(service.runApproved({ instance: 'i', source: 'x', file: null, private: false })).rejects.toThrow(/NameError/);
    const closed = new McpForBlenderConnector('127.0.0.1', 1);
    await expect(closed.call('get_addon_info', {}, 2000)).rejects.toBeInstanceOf(ConnectorError);
    expect(await new BlenderService(() => closed, WORDS).status()).toMatchObject({ state: 'offline' });
  });

  it.each([
    ['an older protocol', { protocol_version: 12 }, 'too-old'],
    ['a missing command', { capabilities: ['get_addon_info', 'get_scene_info', 'get_viewport_screenshot'] }, 'missing'],
  ])('sends nothing but the handshake to an add-on with %s, and says why', async (_name, over, kind) => {
    const received: string[] = [];
    const port = await fakeAddon((req) => (received.push(req.type), handshake(over)));
    const service = new BlenderService(() => new McpForBlenderConnector('127.0.0.1', port), WORDS);
    const calls = [
      () => service.instance(),
      () => service.runApproved({ instance: 'i', source: 'x', file: null, private: false }),
      () => service.look(512),
      () => service.props(null),
      () => service.setProp(null, 'lamp', true),
      () => service.importFile('C:/x.glb', null, false),
      () => service.render({ scene: null, camera: null, width: 64, height: 64, out: 'x.png' }, false),
    ];
    for (const call of calls) {
      await expect(call()).rejects.toThrow(`incompatible ${kind}`);
    }
    expect(new Set(received)).toEqual(new Set(['get_addon_info']));
  });

  it('runs nothing in another Blender than the approved one', async () => {
    const port = await fakeAddon((req) => (req.type === 'get_addon_info' ? handshake() : { status: 'success', result: { result: `${RESULT_MARK}{"other": true, "output": "", "exit": null}\n` } }));
    const service = new BlenderService(() => new McpForBlenderConnector('127.0.0.1', port), WORDS);
    await expect(service.runApproved({ instance: 'gone', source: 'x', file: null, private: false })).rejects.toThrow('restarted');
  });

  it('reports code that ended itself with a failure, with what it printed', async () => {
    let exit = '{"ok": false, "code": "3"}';
    const port = await fakeAddon((req) => (req.type === 'get_addon_info' ? handshake() : { status: 'success', result: { result: `${RESULT_MARK}{"other": false, "output": "before", "exit": ${exit}}\n` } }));
    const service = new BlenderService(() => new McpForBlenderConnector('127.0.0.1', port), WORDS);
    const run = (): Promise<string> => service.runApproved({ instance: 'i', source: 'x', file: null, private: false });
    await expect(run()).rejects.toThrow('exited 3\nbefore');
    exit = '{"ok": true, "code": "0"}';
    expect(await run()).toBe('before');
  });

  it('says that a Blender on another computer hands over no files, before it is asked for one', async () => {
    const received: string[] = [];
    const far = { address: 'studio.example:9876', call: async (command: string) => (received.push(command), { ok: false as const, message: '' }) };
    const service = new BlenderService(() => far, WORDS);
    expect(service.sharesFiles).toBe(false);
    await expect(service.look(512)).rejects.toThrow('elsewhere studio.example:9876');
    await expect(service.importFile('C:/x.glb', null, false)).rejects.toThrow('elsewhere');
    await expect(service.render({ scene: null, camera: null, width: 64, height: 64, out: 'x.png' }, false)).rejects.toThrow('elsewhere');
    expect(received).toEqual([]);
    expect(['localhost:9876', '127.0.0.1:1', '[::1]:9876', '192.168.0.7:9876', 'Desk:9876'].map((address) => isThisComputer(address, ['desk', '192.168.0.7']))).toEqual([true, true, true, true, true]);
    expect(isThisComputer('192.168.0.8:9876', ['desk', '192.168.0.7'])).toBe(false);
  });

  it('says so when the picture never reached this disk', async () => {
    const port = await fakeAddon((req) => (req.type === 'get_addon_info' ? handshake() : { status: 'success', result: { width: 1 } }));
    const service = new BlenderService(() => new McpForBlenderConnector('127.0.0.1', port), WORDS);
    await expect(service.look(512)).rejects.toThrow('no picture 127.0.0.1');
  });

  it('times out when the add-on never answers', async () => {
    const port = await new Promise<number>((resolve) => {
      server = track(createServer(() => undefined));
      server.listen(0, '127.0.0.1', () => resolve((server!.address() as { port: number }).port));
    });
    await expect(new McpForBlenderConnector('127.0.0.1', port).call('get_addon_info', {}, 200)).rejects.toMatchObject({ kind: 'timeout' });
  });
});

describe('PiaTurnHost: the outer loop for pictures', () => {
  function ports(overrides: Partial<TurnPorts>, calls: { messages: readonly ChatMessage[]; options: Record<string, unknown> }[], images: ImageStore): TurnPorts {
    return {
      chat: async (messages, options) => {
        calls.push({ messages, options });
        if (calls.length === 1) {
          const onToolCall = options['onToolCall'] as (n: string, a: string) => Promise<string>;
          await onToolCall('blender_look', '{"max_size":512}');
          return { text: 'Looking.', toolTrace: [] } as LlmChatResult;
        }
        return { text: 'The room is dark now.' } as LlmChatResult;
      },
      cancel: () => undefined,
      scenePrivate: async () => false,
      capabilities: () => ({ tools: true, streaming: true, sessions: false, modelListing: false, imageAttachments: true }),
      companion: () => null,
      project: async () => ({ project: DEFAULT_PROJECT, closed: false, private: false }),
      vaultId: () => 'v1',
      readsPrivate: () => false,
      contextWindow: () => Promise.resolve(32_000),
      runBlenderTool: (name) => {
        images.put({ base64: 'AAAA', mediaType: 'image/png', source: 'viewport', at: new Date().toISOString(), path: null, private: false });
        return Promise.resolve(`${name} done; the picture is attached to the next message.`);
      },
      changed: () => undefined,
      text: (key) => (key === 'name' ? 'Assistant' : key),
      connection: () => ({ provider: 'anthropic', model: 'm', local: false }),
      offered: () => [],
      keep: async () => undefined,
      ...overrides,
    };
  }

  it('sends the picture a tool made with one more call, and offers the Blender tools', async () => {
    const images = new ImageStore();
    const calls: { messages: readonly ChatMessage[]; options: Record<string, unknown> }[] = [];
    const host = new PiaTurnHost(ports({}, calls, images), images);
    const state = await host.send('Turn the daylight off and show me.');
    expect(calls).toHaveLength(2);
    const offered = (at: number): string[] => (calls[at]!.options['tools'] as { name: string }[]).map((t) => t.name);
    expect(offered(0)).toEqual(BLENDER_TOOLS.map((t) => t.name).filter((name) => name !== TOOL.makeTicket));
    // Drey's own assistant answers here too, and it is told of no crew.
    expect(calls[0].messages[0]!.content).toContain(SEED_IDENTITY);
    expect(calls[0].messages[0]!.content).not.toMatch(/\bPia\b|crew|ticket/i);
    await host.send('Hand it over.', undefined, true);
    expect(offered(2)).toContain(TOOL.makeTicket);
    calls.length = 2;
    expect(calls[0].options['attachments']).toBeUndefined();
    expect(calls[1].options['attachments']).toEqual([{ kind: 'image', mediaType: 'image/png', base64: 'AAAA' }]);
    expect(calls[1].messages.at(-1)?.content).toContain('picture from your last tool call is attached');
    expect(calls[1].messages.some((m) => m.content === 'Turn the daylight off and show me.')).toBe(true);
    expect(images.unsent).toBeNull();
    expect(state.entries.map((e) => e.tool?.name ?? e.text)).toEqual(['Turn the daylight off and show me.', 'blender_look', 'Looking.', 'The room is dark now.']);
    expect(state.notice).toBeNull();
  });

  it('says so when the provider cannot read pictures, and refuses without tools', async () => {
    const images = new ImageStore();
    const calls: { messages: readonly ChatMessage[]; options: Record<string, unknown> }[] = [];
    const blind = new PiaTurnHost(ports({ capabilities: () => ({ tools: true, streaming: true, sessions: false, modelListing: false, imageAttachments: false }) }, calls, images), images);
    expect((await blind.send('look')).notice).toBe('noImages');
    expect(calls).toHaveLength(1);
    const toolless = new PiaTurnHost(ports({ capabilities: () => ({ tools: false, streaming: true, sessions: false, modelListing: false, imageAttachments: true }) }, [], images), images);
    expect((await toolless.send('look')).notice).toBe('noTools');
  });

  it('puts a dropped screenshot on the owner message', async () => {
    const images = new ImageStore();
    images.put({ base64: 'BBBB', mediaType: 'image/png', source: 'dropped', at: new Date().toISOString(), path: null, private: false });
    const calls: { messages: readonly ChatMessage[]; options: Record<string, unknown> }[] = [];
    const host = new PiaTurnHost(ports({ chat: async (messages, options) => (calls.push({ messages, options }), { text: 'I see it.' } as LlmChatResult) }, calls, images), images);
    await host.send('What is wrong here?');
    expect(calls).toHaveLength(1);
    expect(calls[0].options['attachments']).toEqual([{ kind: 'image', mediaType: 'image/png', base64: 'BBBB' }]);
    expect(calls[0].messages.at(-1)?.content).toMatch(/^\[The owner attached a screenshot/);
  });
});
