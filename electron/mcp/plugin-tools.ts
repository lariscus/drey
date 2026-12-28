/**
 * The plugin-tool registry of Drey's own MCP server (M85, ADR-0077):
 * what plugins put on the program-facing surface through
 * a tool group with `mcp` (`ctx.tools.register`). The registry is dumb on purpose —
 * it collects providers, merges their `tools/list` output after the base
 * vault tools, and routes a `tools/call` by wire name. Names are the
 * plugins' own; a duplicate keeps the earlier registration and logs the
 * loser. The names of the vault tools are the core's: a plugin tool that
 * takes one is neither listed nor called, and the log says so once. A provider's list is read fresh on every listing and call, so a
 * plugin may offer other tools as its state changes (req-551).
 */
import type { PluginMcpTool, PluginMcpToolProvider } from '../../shared/plugin-api';
import { VAULT_TOOL_NAMES, fail, type McpToolDef, type McpToolResult } from '../../shared/vault-tools';

export class PluginMcpTools {
  /** In registration order: on a shared name the earlier provider wins. */
  private readonly providers = new Map<string, PluginMcpToolProvider>();
  /** The clashes with a vault tool the log named already, as `<plugin> <tool>`. */
  private readonly named = new Set<string>();

  constructor(private readonly log: (message: string) => void) {}

  register(pluginId: string, provider: PluginMcpToolProvider): void {
    for (const tool of this.offered(pluginId, provider)) {
      const owner = this.ownerOf(tool.name);
      if (owner !== null && owner !== pluginId) {
        this.log(
          `plugin tool "${tool.name}" of "${pluginId}" collides with "${owner}" — the earlier registration stays`,
        );
      }
    }
    this.providers.set(pluginId, provider);
  }

  /** req-883: takes a provider off the server again (a conversation-tool group registered with `mcp`). */
  unregister(key: string): void {
    this.providers.delete(key);
  }

  /** The merged tool list, vault tools excluded (the server lists those itself). */
  list(): McpToolDef[] {
    const defs: McpToolDef[] = [];
    const seen = new Set<string>();
    for (const [pluginId, provider] of this.providers) {
      for (const tool of this.offered(pluginId, provider)) {
        if (seen.has(tool.name)) {
          continue; // a name an earlier plugin lists
        }
        seen.add(tool.name);
        defs.push({
          name: tool.name,
          description: tool.description,
          inputSchema: {
            type: 'object',
            properties: { ...tool.inputSchema.properties },
            ...(tool.inputSchema.required !== undefined ? { required: [...tool.inputSchema.required] } : {}),
          },
        });
      }
    }
    return defs;
  }

  /** True when `name` belongs to a plugin tool (the server routes on this). */
  has(name: string): boolean {
    return this.ownerOf(name) !== null;
  }

  /** Runs one plugin tool by wire name; a refused name is `isError` text. */
  async call(name: string, args: Readonly<Record<string, unknown>>, foreign: readonly string[] = []): Promise<McpToolResult> {
    const owner = this.ownerOf(name);
    const provider = owner === null ? undefined : this.providers.get(owner);
    if (provider === undefined) {
      return fail(`unknown tool "${name}" — see tools/list`);
    }
    try {
      const result = await provider.call(name, args, foreign);
      return { content: [{ type: 'text', text: result.text }], ...(result.isError ? { isError: true } : {}), ...(result.foreign === undefined ? {} : { foreign: result.foreign }) };
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      return fail(`tool "${name}" failed: ${text}`);
    }
  }

  /** What a provider offers now, without a name the vault tools use (a program would call one tool and get the other). */
  private offered(pluginId: string, provider: PluginMcpToolProvider): readonly PluginMcpTool[] {
    return provider.tools().filter((tool) => {
      if (!VAULT_TOOL_NAMES.has(tool.name)) {
        return true;
      }
      const clash = `${pluginId} ${tool.name}`;
      if (!this.named.has(clash)) {
        this.named.add(clash);
        this.log(`plugin tool "${tool.name}" of "${pluginId}" is not offered: Drey's own vault tool has that name`);
      }
      return false;
    });
  }

  /**
   * The plugin whose current list holds `name` — read fresh, since a provider's list may change while it
   * runs (req-551: the tickets plugin offers `crew_request` until Drey Service is bound, the fleet tools after).
   */
  private ownerOf(name: string): string | null {
    for (const [pluginId, provider] of this.providers) {
      if (this.offered(pluginId, provider).some((tool) => tool.name === name)) {
        return pluginId;
      }
    }
    return null;
  }
}
