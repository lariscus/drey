import { ipcMain, shell } from 'electron';
import { BlockedSitesState, IPC_CHANNELS, McpClientServerStatus, McpKeyChange, McpStatus, OpenDocsReply } from '../../shared/ipc-api';
import { AppConfigStore } from '../app-config';
import { openFile } from '../../shared/node/open-file';
import { McpHttpTransport } from '../mcp';
import { McpClientManager } from '../mcp-client';
import { changeMcpKey } from '../mcp-keys';
import type { BlockedSitesFile } from '../web-tabs/blocked-sites-file';
import type { WebTabs } from '../web-tabs/web-tabs';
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
  webTabs: Pick<WebTabs, 'clear'>;
  blockedSites: Pick<BlockedSitesFile, 'state' | 'open'>;
  toolApprovalBridge: ToolApprovalBridge;
  openDocsBridge: OpenDocsBridge;
}

/** `mcp:status` and `mcp:key` for the Settings pane + the `mcp:write-decision` reply channel. */
export function registerMcpHandlers({
  appConfig,
  mcpHttp,
  syncMcpHttp,
  stdioBridgePath,
  mcpWriteBridge,
  mcpClients,
  webTabs,
  blockedSites,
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
  ipcMain.handle(IPC_CHANNELS.mcpWriteShown, (_event, id: number): void => mcpWriteBridge.shown(id));
  ipcMain.handle(IPC_CHANNELS.toolsApprovalShown, (_event, id: number): void => toolApprovalBridge.shown(id));
  // The assistant's external MCP servers (ADR-0063).
  ipcMain.handle(IPC_CHANNELS.toolsStatus, (): McpClientServerStatus[] => mcpClients.status());
  ipcMain.handle(IPC_CHANNELS.webTabsClear, (): Promise<boolean> => webTabs.clear());
  ipcMain.handle(IPC_CHANNELS.blockedSitesState, (): Promise<BlockedSitesState> => blockedSites.state());
  ipcMain.handle(IPC_CHANNELS.blockedSitesOpen, (): Promise<boolean> => blockedSites.open((file) => openFile(file, (one) => shell.openPath(one))));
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
