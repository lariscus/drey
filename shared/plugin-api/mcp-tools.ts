/**
 * A plugin's tools as Drey's own MCP server lists and runs them (ADR-0077). A plugin puts them there with `mcp` on a
 * tool group (`ctx.tools.register`); they appear beside the base vault tools for every program connected to the
 * server.
 *
 * The shapes mirror the server's `McpToolDef`/`McpToolResult` (the server owns those; the SDK stays free of the
 * electron imports). Tool names are the plugin's own (`fleet_run`): prefix them so they cannot collide with `vault_*`
 * or another plugin's tools. The earlier registration wins over a later duplicate, and the collision is logged.
 */

/** One tool as MCP `tools/list` returns it (JSON Schema). */
export interface PluginMcpTool {
  /** Full wire name, e.g. `fleet_run`. */
  readonly name: string;
  readonly description: string;
  readonly inputSchema: {
    readonly type: 'object';
    readonly properties: Readonly<Record<string, unknown>>;
    readonly required?: readonly string[];
  };
}

/** What a call answers: one text block, optionally flagged as an error. */
export interface PluginMcpToolResult {
  readonly text: string;
  readonly isError?: boolean;
  /** SDK 1.226 (ADR-0152): the sources of text from others in it, by the names the owner reads. Never sent to the program. */
  readonly foreign?: readonly string[];
}

/**
 * SDK 1.269: who calls a tool on Drey's MCP server. Only `program` is known to Drey. The place is what the caller says
 * of itself: show it or look something up by it, and never let it open anything.
 */
export interface McpToolCaller {
  /** The name the owner gave the key the program sent; null when it sent none. */
  readonly program: string | null;
  /** The folder the program says it works in, as it wrote it; null when it said none. */
  readonly folder: string | null;
  /** The Git branch it says is checked out there; null when it said none. */
  readonly branch: string | null;
}

/** The plugin-side half of the seam. */
export interface PluginMcpToolProvider {
  /** The current tool list — read fresh on every `tools/list`. */
  readonly tools: () => readonly PluginMcpTool[];
  /** Runs one tool by wire name. A failed call is `isError` text the model can act on. `foreign` (SDK 1.267): the sources of text from others the program read through Drey. */
  readonly call: (
    name: string,
    args: Readonly<Record<string, unknown>>,
    foreign?: readonly string[],
  ) => Promise<PluginMcpToolResult>;
}
