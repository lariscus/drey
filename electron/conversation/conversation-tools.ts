/**
 * The conversation tools' registry (req-883, ADR-0133): what plugins register through `ctx.tools.register`
 * (SDK 1.163), one provider per group. A model call takes the groups it names (`MainChatOptions.toolGroups`); a
 * provider that `writes` rides only while the call reaches a vault. A name another provider already offers keeps the
 * earlier one, and a name the call's own tools or the vault set offer is theirs. Providers marked `mcp` are put on
 * Drey's MCP server through `mcpProviderOf`.
 */
import type { ConversationToolProvider, McpToolCaller, PluginMcpToolProvider } from '../../shared/plugin-api';
import type { ToolSpec } from '../../shared/llm';

/** Where a group goes: the registry and, with `mcp`, Drey's MCP server (`PluginMcpTools`). */
export interface ToolGroupTargets {
  readonly tools: Pick<ConversationTools, 'register'>;
  readonly mcp: { register(key: string, provider: PluginMcpToolProvider): void; unregister(key: string): void };
  /** The program whose call on the MCP server runs now. */
  readonly caller: () => McpToolCaller | undefined;
}

/**
 * `ctx.tools.register` (req-883): the group into the registry and, with `mcp`, onto Drey's MCP server; the returned
 * function takes it off both. A group registered already is refused and logged, the earlier one stays, and the
 * returned function does nothing.
 */
export function registerToolGroup(targets: ToolGroupTargets, pluginId: string, provider: ConversationToolProvider): () => void {
  const off = targets.tools.register(pluginId, provider);
  if (off === null) {
    return () => undefined;
  }
  const key = `${pluginId}#${provider.group}`;
  const onMcp = provider.mcp === true;
  if (onMcp) {
    targets.mcp.register(key, mcpProviderOf(provider, targets.caller));
  }
  return () => {
    off();
    if (onMcp) {
      targets.mcp.unregister(key);
    }
  };
}

interface Entry {
  readonly pluginId: string;
  readonly provider: ConversationToolProvider;
}

/** The registered tools one call takes: their specs, and the run of one of them. */
export interface CallGroupTools {
  readonly specs: readonly ToolSpec[];
  run(name: string, argsJson: string, signal?: AbortSignal): Promise<string>;
  /** The plugin whose tool `name` is. */
  pluginOf(name: string): string | null;
  /** Whether `name` belongs to a group that changes things (`writes`). */
  writes(name: string): boolean;
  /** The group whose tool `name` answers with text from others; null for any other tool. */
  foreign(name: string): string | null;
}

/** What a call asks of the registry. */
export interface GroupRequest {
  readonly groups: readonly string[] | 'all';
  /** The call reaches a vault: a writing group may ride. */
  readonly writable: boolean;
  /** Names the call already offers; registered tools of the same name are left out. */
  readonly taken: ReadonlySet<string>;
  /** Whether the profile of the turn may use what a plugin adds; absent: all. */
  readonly mayUse?: (pluginId: string) => boolean;
}

export class ConversationTools {
  private readonly entries: Entry[] = [];

  constructor(private readonly log: (message: string) => void = () => undefined) {}

  /** Registers a group; null when the group is already registered (logged, the earlier one stays). */
  register(pluginId: string, provider: ConversationToolProvider): (() => void) | null {
    const earlier = this.entries.find((entry) => entry.provider.group === provider.group);
    if (earlier !== undefined) {
      this.log(`tool group "${provider.group}" of "${pluginId}" is already registered by "${earlier.pluginId}" — the earlier registration stays`);
      return null;
    }
    const entry: Entry = { pluginId, provider };
    this.entries.push(entry);
    return () => {
      const at = this.entries.indexOf(entry);
      if (at >= 0) {
        this.entries.splice(at, 1);
      }
    };
  }

  /** Whether a plugin has a group the chats take. */
  isOf(pluginId: string): boolean {
    return this.entries.some((entry) => entry.pluginId === pluginId && entry.provider.chat !== false);
  }

  /** The registered groups' tools for one call; none when it names no group. */
  forCall(request: GroupRequest): CallGroupTools {
    const owners = new Map<string, Entry>();
    const specs: ToolSpec[] = [];
    for (const entry of this.entries) {
      const { pluginId, provider } = entry;
      if (request.mayUse?.(pluginId) === false || provider.chat === false || !named(request.groups, provider.group) || (provider.writes && !request.writable)) {
        continue;
      }
      for (const spec of readSpecs(provider, (error) => this.log(`tool group "${provider.group}" of "${pluginId}" listed nothing: ${error}`))) {
        if (request.taken.has(spec.name) || owners.has(spec.name)) {
          this.log(`tool "${spec.name}" of the group "${provider.group}" is not offered: another tool of the call has that name`);
          continue;
        }
        owners.set(spec.name, entry);
        specs.push(spec);
      }
    }
    return {
      specs,
      run: (name, argsJson, signal) => {
        const provider = owners.get(name)?.provider;
        return provider === undefined ? Promise.resolve(`Error: there is no tool "${name}" in this call.`) : runTool(provider, name, argsJson, signal);
      },
      pluginOf: (name) => owners.get(name)?.pluginId ?? null,
      writes: (name) => owners.get(name)?.provider.writes === true,
      foreign: (name) => foreignGroup(owners.get(name)?.provider),
    };
  }
}

const foreignGroup = (provider: ConversationToolProvider | undefined): string | null => (provider?.foreign === true ? provider.group : null);

const named = (groups: readonly string[] | 'all', group: string): boolean => groups === 'all' || groups.includes(group);

function readSpecs(provider: ConversationToolProvider, onError: (error: string) => void): readonly ToolSpec[] {
  try {
    return provider.specs();
  } catch (error) {
    onError(error instanceof Error ? error.message : String(error));
    return [];
  }
}

/** One call for a model: a flagged result reads `Error: <text>` (ADR-0071). */
async function runTool(provider: ConversationToolProvider, name: string, argsJson: string, signal?: AbortSignal): Promise<string> {
  try {
    const result = await provider.call(name, argsJson, signal);
    return typeof result === 'string' ? result : result.isError === true ? `Error: ${result.text}` : result.text;
  } catch (error) {
    if (signal?.aborted === true) {
      throw error;
    }
    return `Error: ${error instanceof Error ? error.message : String(error)}`;
  }
}

/**
 * A provider as Drey's MCP server takes it: its specs as MCP tools, its result as it came (a string a plain result,
 * `{ text, isError }` as flagged); a throw reaches the server, which answers its own failure result.
 */
export function mcpProviderOf(provider: ConversationToolProvider, caller: () => McpToolCaller | undefined): PluginMcpToolProvider {
  return {
    tools: () =>
      provider.specs().map((spec) => ({
        name: spec.name,
        description: spec.description,
        inputSchema: { type: 'object' as const, properties: spec.parameters.properties, ...(spec.parameters.required === undefined ? {} : { required: spec.parameters.required }) },
      })),
    call: async (name, args) => {
      const result = await provider.call(name, JSON.stringify(args), undefined, caller());
      const source = foreignGroup(provider);
      return { ...(typeof result === 'string' ? { text: result } : result), ...(source === null ? {} : { foreign: [source] }) };
    },
  };
}
