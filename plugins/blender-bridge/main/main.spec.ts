import { createServer, type Server, type Socket } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { RESULT_MARK } from '../shared/python';
import { BlenderService, type BlenderWords } from './blender-service';
import { ConnectorError, McpForBlenderConnector } from './connector';
import { isThisComputer } from './this-computer';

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
