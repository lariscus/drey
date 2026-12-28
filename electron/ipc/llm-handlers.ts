import { ipcMain } from 'electron';
import { IPC_CHANNELS, LlmConnectionTest, LlmDebugEntry, LlmEndpoint, type ModelSourceRow } from '../../shared/ipc-api';
import type { LlmClient, LlmDebugLog, LlmTaskRegistry } from '../llm';
import type { ModelSources } from '../plugin-models';

export interface LlmHandlerDeps {
  llm: LlmClient;
  llmDebug: LlmDebugLog;
  llmTasks: LlmTaskRegistry;
  modelSources: Pick<ModelSources, 'list'>;
}

/**
 * LLM IPC — the transport-level handlers that stay BASE (ADR-0044):
 * model discovery / connection test, the debug-log feed, and generation
 * cancel. The action/ask/summary/thread channels moved into the assistant
 * plugin (`plugin:invoke` on its own methods).
 */
export function registerLlmHandlers({ llm, llmDebug, llmTasks, modelSources }: LlmHandlerDeps): void {
  ipcMain.handle(IPC_CHANNELS.llmListModels, (_event, override?: LlmEndpoint): Promise<string[]> =>
    llm.listModels(override),
  );
  ipcMain.handle(
    IPC_CHANNELS.llmTestConnection,
    (_event, override?: LlmEndpoint): Promise<LlmConnectionTest> => llm.testConnection(override),
  );
  ipcMain.handle(IPC_CHANNELS.llmModelSources, (): readonly ModelSourceRow[] => modelSources.list());
  ipcMain.handle(IPC_CHANNELS.llmDebugList, (): LlmDebugEntry[] => llmDebug.all());
  ipcMain.handle(IPC_CHANNELS.llmDebugClear, (): void => llmDebug.clear());
  ipcMain.handle(IPC_CHANNELS.llmCancel, (_event, taskId: string): boolean =>
    llmTasks.cancel(taskId),
  );
}
