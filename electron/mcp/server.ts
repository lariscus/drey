/**
 * The vault MCP server: the protocol layer of the official
 * `@modelcontextprotocol/sdk` over the vault tool set (`vault-tools.ts`).
 * Tools only, and an introduction (`instructions.ts`). Transport-agnostic -- `http-transport.ts` connects one
 * instance per request and the bundled stdio bridge proxies to that over
 * HTTP.
 *
 * The low-level `Server` rather than the SDK's `McpServer` helper: the
 * tool definitions already are JSON Schemas, and `VaultTools.call`
 * already answers in the `tools/call` result shape. Hand-rolled until
 * milestone 63 (ADR-0063).
 */
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { withForeignSources } from '../../shared/vault-tools';
import { MCP_INSTRUCTIONS } from './instructions';
import type { PluginMcpTools } from './plugin-tools';
import type { VaultCallOptions, VaultTools } from './vault-tools';

export const MCP_SERVER_NAME = 'drey-vault';

/**
 * What the programs connected to Drey's MCP server read through it that others wrote (ADR-0152). A request does not say
 * which conversation of a program it belongs to, so they share one list, and it lasts until Drey ends: whatever a program
 * then changes in the vault is asked. What a program reads elsewhere, on the web or in another tool, Drey does not see.
 */
export class ForeignReads {
  private list: readonly string[] = [];

  get sources(): readonly string[] {
    return this.list;
  }

  readonly add = (sources: readonly string[]): void => {
    this.list = withForeignSources(this.list, sources);
  };
}

/** A fresh server over the tool set; the caller connects it to a transport.
 *  `pluginTools` (M85) lists a plugin's registered tools after the vault
 *  tools and routes their calls. `options` (milestone 937,
 *  C1): what every vault call is judged by, read per call — a connected program
 *  is never a model on this computer (`mcpCallOptions`). */
export function createVaultMcpServer(
  tools: VaultTools,
  version: string,
  pluginTools?: PluginMcpTools,
  options: () => VaultCallOptions = () => ({}),
  reads: ForeignReads = new ForeignReads(),
): Server {
  const server = new Server({ name: MCP_SERVER_NAME, version }, { capabilities: { tools: {} }, instructions: MCP_INSTRUCTIONS });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [...tools.list(), ...(pluginTools?.list() ?? [])],
  }));
  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    // Unknown names and bad arguments come back as `isError` text from
    // `VaultTools`, so the model can correct itself.
    const result = pluginTools !== undefined && pluginTools.has(request.params.name)
      ? await pluginTools.call(request.params.name, request.params.arguments ?? {}, reads.sources)
      : await tools.call(request.params.name, request.params.arguments ?? {}, { ...options(), foreign: () => reads.sources });
    reads.add(result.foreign ?? []);
    return { content: result.content, ...(result.isError ? { isError: true } : {}) };
  });
  return server;
}
