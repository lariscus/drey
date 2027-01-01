import { dialog, ipcMain } from 'electron';
import { IPC_CHANNELS } from '../../shared/ipc-api';
import type { AgentPluginOutcome, AgentPluginPick, AgentPluginView } from '../../shared/ipc/agent-plugins';
import type { AgentPlugins } from '../agent-plugins';
import { refocusRenderer } from '../focus';

/** The packages he agreed to, for the window. `agentPluginsAgree` is the one way something of one comes into force. */
export function registerAgentPluginsHandlers({ agentPlugins }: { readonly agentPlugins: AgentPlugins }): void {
  ipcMain.handle(IPC_CHANNELS.agentPluginsPick, async (_event, title: string): Promise<AgentPluginPick> => {
    const { canceled, filePaths } = await dialog.showOpenDialog({ title, properties: ['openDirectory'] });
    refocusRenderer();
    return canceled || filePaths[0] === undefined ? { kind: 'cancelled' } : agentPlugins.pick(filePaths[0]);
  });
  ipcMain.handle(IPC_CHANNELS.agentPluginsLookAt, (_event, at: string): Promise<AgentPluginPick> => agentPlugins.lookAt(at));
  ipcMain.handle(IPC_CHANNELS.agentPluginsNews, (): Promise<void> => agentPlugins.askForNews());
  ipcMain.handle(IPC_CHANNELS.agentPluginsList, (): Promise<readonly AgentPluginView[]> => agentPlugins.list());
  ipcMain.handle(IPC_CHANNELS.agentPluginsAgree, (_event, folder: string, seen: string): Promise<AgentPluginOutcome> => agentPlugins.agree(folder, seen));
  ipcMain.handle(IPC_CHANNELS.agentPluginsEnabled, (_event, name: string, enabled: boolean): Promise<void> => agentPlugins.setEnabled(name, enabled));
  ipcMain.handle(IPC_CHANNELS.agentPluginsApproval, (_event, name: string, server: string, approval: 'ask' | 'allow'): Promise<void> => agentPlugins.setApproval(name, server, approval));
  ipcMain.handle(IPC_CHANNELS.agentPluginsRemove, (_event, name: string): Promise<void> => agentPlugins.remove(name));
}
