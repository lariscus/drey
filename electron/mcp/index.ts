/**
 * `electron/mcp` -- the vault MCP server (ADR-0021). Thin barrel; import
 * from here, never from a file inside (enforced by `eslint.config.mjs`).
 */
export { VaultTools } from './vault-tools';
export { NO_VAULT, suggestSession } from './vault-tools';
export type {
  ApproveAction,
  ConfirmWrite,
  McpToolDef,
  McpToolResult,
  McpTextContent,
  VaultCallOptions,
  VaultToolDeps,
  VaultWriteRule,
} from './vault-tools';
export { createVaultMcpServer, ForeignReads, MCP_SERVER_NAME } from './server';
export { keySent, newAccessKey } from './access-key';
export { askForCaller, mcpCaller, toolCaller } from './caller';
export { McpHttpTransport } from './http-transport';
export { PluginMcpTools } from './plugin-tools';
export { LinkGuardedVault } from './link-guarded-vault';
export { entryExistsIn, guardInsideOnly, landingRefusal, linkedIn } from './landing';
