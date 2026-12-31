/**
 * Conversation tools (SDK 1.163, req-883, ADR-0133): a plugin registers its tools once, as a provider per
 * tool group, instead of handing them to every call (`MainChatOptions.tools`). A model call takes a registered
 * group's tools only when it names the group (`MainChatOptions.toolGroups`); `mcp` puts them on Drey's MCP server
 * too. A group has no switch of its own: switching
 * the plugin off takes its tools away (owner, 2026-12-13).
 */
import type { ToolSpec } from '../llm';
import type { McpToolCaller, PluginMcpToolResult } from './mcp-tools';

export interface ConversationToolProvider {
  /**
   * The tool group, namespaced by the plugin (`tickets.crew`): what a call names to take these tools. A group
   * registers once: a later registration of the same group is refused and logged, the earlier one stays.
   */
  readonly group: string;
  /**
   * The tools change something: a call offers them only while it reaches a vault (`vaultToolsScope`) and
   * the owner lets the vault set write without asking (`tools.vault.write: 'auto'`). A group's call is never put to
   * the owner for approval, so under `confirm` (the default) and `off` a writing group does not ride.
   */
  readonly writes: boolean;
  /**
   * SDK 1.226 (ADR-0152): what the tools answer was written by others (a browser's page, a mailbox): once one ran, a
   * change of the vault without a way back is asked in that conversation (ADR-0225). The owner reads `group` as the source.
   */
  readonly foreign?: true;
  /** Offered to model calls that name the group; default true. `false` with `mcp` = Drey's MCP server only. */
  readonly chat?: boolean;
  /** Also listed and run on Drey's MCP server, for the programs connected to it. */
  readonly mcp?: boolean;
  /**
   * The tools now; read fresh on every call and listing, so the list may follow the plugin's state. SDK 1.261: one that
   * only reads says `again`, so that its old answers may give way in a long conversation (`ToolSpec.again`).
   */
  specs(): readonly ToolSpec[];
  /**
   * Runs one of `specs()` by name. A failure is text starting with `Error:` that says how to correct the call
   * (ADR-0071), or `{ text, isError: true }`; a model call reads the latter as `Error: <text>`, Drey's MCP server
   * flags it as an error result. A plain string is a plain result on the MCP server, whatever it starts with. A throw
   * becomes `Error: …` for a model call and the server's own failure result. `signal` is the call's cancellation
   * (absent on the MCP server). SDK 1.269: `caller` is the program on Drey's MCP server, absent for a model call.
   */
  call(name: string, argsJson: string, signal?: AbortSignal, caller?: McpToolCaller): Promise<string | PluginMcpToolResult>;
}
