import { describe, expect, it } from 'vitest';
import type { ConversationToolProvider } from '../../shared/plugin-api';
import type { McpToolCaller, PluginMcpToolProvider } from '../../shared/plugin-api';
import { PluginMcpTools } from '../mcp';
import { ConversationTools, mcpProviderOf, registerToolGroup } from './conversation-tools';

const spec = (name: string) => ({ name, description: name, parameters: { type: 'object' as const, properties: { x: { type: 'string' } }, required: ['x'] } });

function provider(group: string, names: string[], options: Partial<ConversationToolProvider> = {}): ConversationToolProvider & { calls: string[] } {
  const calls: string[] = [];
  return {
    group,
    writes: false,
    specs: () => names.map(spec),
    call: async (name, argsJson) => {
      calls.push(`${name} ${argsJson}`);
      return name === 'bad' ? 'Error: try again' : `${name} done`;
    },
    calls,
    ...options,
  };
}

const none = new Set<string>();

describe('the conversation tools registry (req-883)', () => {
  it('a call takes only the groups it names, or all; a chat:false group none', async () => {
    const tools = new ConversationTools();
    const crew = provider('tickets.crew', ['crew_a']);
    tools.register('tickets', crew);
    tools.register('other', provider('other.x', ['x_b']));
    tools.register('tickets', provider('tickets.fleet', ['fleet_run'], { chat: false, mcp: true }));
    expect(tools.forCall({ groups: [], writable: true, taken: none }).specs).toEqual([]);
    expect(tools.forCall({ groups: ['tickets.crew'], writable: true, taken: none }).specs.map((s) => s.name)).toEqual(['crew_a']);
    const all = tools.forCall({ groups: 'all', writable: true, taken: none });
    expect(all.specs.map((s) => s.name)).toEqual(['crew_a', 'x_b']);
    expect(await all.run('crew_a', '{"x":"1"}')).toBe('crew_a done');
    expect(await all.run('fleet_run', '{}')).toMatch(/^Error: there is no tool "fleet_run"/);
    expect(crew.calls).toEqual(['crew_a {"x":"1"}']);
  });

  it('a writing group rides only a call that reaches a vault; a taken name and a later duplicate are left out', () => {
    const tools = new ConversationTools();
    tools.register('a', provider('a.w', ['w_one', 'shared'], { writes: true }));
    tools.register('b', provider('b.r', ['shared', 'vault_read']));
    expect(tools.forCall({ groups: 'all', writable: false, taken: new Set(['vault_read']) }).specs.map((s) => s.name)).toEqual(['shared']);
    expect(tools.forCall({ groups: 'all', writable: true, taken: none }).specs.map((s) => s.name)).toEqual(['w_one', 'shared', 'vault_read']);
  });

  it('a group registers once — a later duplicate is refused and logged, the earlier stays — and unregisters', async () => {
    const logged: string[] = [];
    const tools = new ConversationTools((line) => logged.push(line));
    const off = tools.register('a', provider('a.g', ['t']));
    expect(off).not.toBeNull();
    expect(tools.register('b', provider('a.g', ['u']))).toBeNull();
    expect(logged).toEqual(['tool group "a.g" of "b" is already registered by "a" — the earlier registration stays']);
    expect(tools.forCall({ groups: 'all', writable: true, taken: none }).specs.map((s) => s.name)).toEqual(['t']);
    off?.();
    expect(tools.forCall({ groups: 'all', writable: true, taken: none }).specs).toEqual([]);
    tools.register('b', provider('a.g', ['u'], { call: async () => Promise.reject(new Error('boom')) }));
    const call = tools.forCall({ groups: 'all', writable: true, taken: none });
    expect(await call.run('u', '{}')).toBe('Error: boom');
  });

  it('a flagged result reads as Error text for a model call, a plain one as it came', async () => {
    const tools = new ConversationTools();
    tools.register('a', provider('a.g', ['flag', 'raw'], { call: async (name) => (name === 'flag' ? { text: 'no such run', isError: true } : 'Error: line 3 of the run output') }));
    const call = tools.forCall({ groups: 'all', writable: true, taken: none });
    expect(await call.run('flag', '{}')).toBe('Error: no such run');
    expect(await call.run('raw', '{}')).toBe('Error: line 3 of the run output');
  });

  it('on the MCP server a group answers exactly as the provider registered directly (tools/list and tools/call)', async () => {
    // The fleet tools before req-883: a PluginMcpToolProvider on the server. After: the same provider as a group,
    // passed through as fleetToolGroup does, put on the server by mcpProviderOf.
    const direct: PluginMcpToolProvider = {
      tools: () => [{ name: 'fleet_watch', description: 'Tail', inputSchema: { type: 'object', properties: { run: { type: 'string' } }, required: ['run'] } }],
      call: async (_name, args) => {
        if (args['run'] === 'boom') {
          throw new Error('boom');
        }
        return args['run'] === 'gone' ? { text: 'unknown run', isError: true } : { text: 'Error: the build failed at step 2' };
      },
    };
    const group: ConversationToolProvider = {
      group: 'tickets.fleet',
      writes: true,
      chat: false,
      mcp: true,
      specs: () => direct.tools().map((tool) => ({ name: tool.name, description: tool.description, parameters: { type: 'object' as const, properties: { ...tool.inputSchema.properties }, ...(tool.inputSchema.required === undefined ? {} : { required: [...tool.inputSchema.required] }) } })),
      call: async (name, argsJson) => direct.call(name, JSON.parse(argsJson) as Record<string, unknown>),
    };
    const before = new PluginMcpTools(() => undefined);
    before.register('tickets', direct);
    const after = new PluginMcpTools(() => undefined);
    after.register('tickets#tickets.fleet', mcpProviderOf(group, () => undefined));
    expect(after.list()).toEqual(before.list());
    for (const run of ['r1', 'gone', 'boom']) {
      expect(await after.call('fleet_watch', { run })).toEqual(await before.call('fleet_watch', { run }));
    }
    expect(await after.call('fleet_watch', { run: 'boom' })).toEqual({ content: [{ type: 'text', text: 'tool "fleet_watch" failed: boom' }], isError: true });
    expect(await after.call('fleet_watch', { run: 'r1' })).toEqual({ content: [{ type: 'text', text: 'Error: the build failed at step 2' }] });
    after.unregister('tickets#tickets.fleet');
    expect(after.list()).toEqual([]);
  });

  it('tells a tool on the MCP server which program calls, read at the call, and a model call nothing', async () => {
    const heard: unknown[] = [];
    let caller: McpToolCaller | undefined;
    const tools = new ConversationTools();
    const mcp = new PluginMcpTools(() => undefined);
    registerToolGroup({ tools, mcp, caller: () => caller }, 'tickets', provider('tickets.fleet', ['ask'], { mcp: true, call: async (_name, _args, _signal, who) => (heard.push(who), 'ok') }));
    caller = { program: 'Claude Code', folder: 'C:\\work\\cookbook', branch: 'share-picture' };
    await mcp.call('ask', {});
    await tools.forCall({ groups: 'all', writable: true, taken: none }).run('ask', '{}');
    expect(heard).toEqual([caller, undefined]);
  });

  it('ctx.tools.register: a group onto the registry and the MCP server, and off both with the plugin; a duplicate nowhere', () => {
    const tools = new ConversationTools(() => undefined);
    const mcp = new PluginMcpTools(() => undefined);
    const off = registerToolGroup({ tools, mcp, caller: () => undefined }, 'tickets', provider('tickets.fleet', ['fleet_run'], { chat: false, mcp: true }));
    const twin = registerToolGroup({ tools, mcp, caller: () => undefined }, 'other', provider('tickets.fleet', ['other_run'], { mcp: true }));
    expect(mcp.list().map((tool) => tool.name)).toEqual(['fleet_run']);
    twin();
    expect(mcp.has('fleet_run')).toBe(true);
    off();
    expect(mcp.list()).toEqual([]);
    expect(tools.register('again', provider('tickets.fleet', ['x']))).not.toBeNull();
  });
});
