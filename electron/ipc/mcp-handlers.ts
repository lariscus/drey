import { ipcMain } from 'electron';
import { IPC_CHANNELS, McpClientServerStatus, McpKeyChange, McpStatus, OpenDocsReply } from '../../shared/ipc-api';
import { AppConfigStore } from '../app-config';
import { McpHttpTransport, newAccessKey } from '../mcp';
import { McpClientManager } from '../mcp-client';
import { McpWriteBridge } from './mcp-write-bridge';
import { OpenDocsBridge } from './open-docs-bridge';
import { ToolApprovalBridge } from './tool-approval-bridge';

export interface McpHandlerDeps {
  appConfig: AppConfigStore;
  mcpHttp: McpHttpTransport;
  syncMcpHttp: () => Promise<void>;
  /** Absolute path to the bundled stdio-bridge script, for the client snippet. */
  stdioBridgePath: () => string;
  mcpWriteBridge: McpWriteBridge;
  mcpClients: McpClientManager;
  toolApprovalBridge: ToolApprovalBridge;
  openDocsBridge: OpenDocsBridge;
}

/** One change of the server's key. A new one is made only where it can be stored encrypted. */
export function changeMcpKey(appConfig: AppConfigStore, change: McpKeyChange): void {
  const { mcp } = appConfig.get();
  if (change === 'stop') {
    appConfig.patch({ mcp: { ...mcp, askKey: false } });
    return;
  }
  if (!appConfig.canSealSecrets) {
    throw new Error('This computer cannot store the key encrypted.');
  }
  appConfig.patch({ mcp: { ...mcp, askKey: true, key: change === 'new' || mcp.key === '' ? newAccessKey() : mcp.key } });
}

/** `mcp:status` and `mcp:key` for the Settings pane + the `mcp:write-decision` reply channel. */
export function registerMcpHandlers({
  appConfig,
  mcpHttp,
  syncMcpHttp,
  stdioBridgePath,
  mcpWriteBridge,
  mcpClients,
  toolApprovalBridge,
  openDocsBridge,
}: McpHandlerDeps): void {
  ipcMain.handle(IPC_CHANNELS.mcpStatus, (): McpStatus => ({
    enabled: appConfig.get().mcp.enabled,
    httpListening: mcpHttp.running,
    httpPort: mcpHttp.activePort,
    stdioBridgePath: stdioBridgePath(),
    canStoreKey: appConfig.canSealSecrets,
  }));
  ipcMain.handle(IPC_CHANNELS.mcpKey, async (_event, change: McpKeyChange): Promise<void> => {
    changeMcpKey(appConfig, change);
    await syncMcpHttp();
  });
  ipcMain.handle(IPC_CHANNELS.mcpWriteDecision, (_event, id: number, approved: boolean): void => {
    mcpWriteBridge.resolveDecision(id, approved);
  });
  // The assistant's external MCP servers (ADR-0063).
  ipcMain.handle(IPC_CHANNELS.toolsStatus, (): McpClientServerStatus[] => mcpClients.status());
  ipcMain.handle(IPC_CHANNELS.toolsReconnect, async (_event, id: string): Promise<McpClientServerStatus[]> => {
    await mcpClients.reconnect(String(id));
    return mcpClients.status();
  });
  ipcMain.handle(IPC_CHANNELS.toolsApprovalDecision, (_event, id: number, approved: boolean): void => {
    toolApprovalBridge.resolveDecision(id, approved === true);
  });
  // The editor's answer to a vault tool's question about open tabs (ADR-0071).
  ipcMain.handle(IPC_CHANNELS.openDocsReply, (_event, id: number, reply: OpenDocsReply): void => {
    openDocsBridge.resolveReply(id, reply);
  });
}
