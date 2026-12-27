import type { BrowserWindow } from 'electron';
import { IPC_CHANNELS, type McpWriteRequest } from '../../shared/ipc-api';
import { OwnerQuestions } from './owner-questions';

const CHANNELS = { ask: IPC_CHANNELS.mcpWriteRequest, withdraw: IPC_CHANNELS.mcpWriteWithdrawn };

/**
 * Shows the owner a change of a note and asks for his yes (ADR-0021), for a connected program and for the Assistant.
 * How long it waits, and what ends it: {@link OwnerQuestions}. No model ever overwrites a file unattended.
 */
export class McpWriteBridge {
  private readonly questions: OwnerQuestions;

  constructor(getMainWindow: () => BrowserWindow | null) {
    this.questions = new OwnerQuestions(() => getMainWindow()?.webContents ?? null);
  }

  /** `origin: 'assistant'` stands on every change of a plugin, also when a connected program called the plugin's tool. */
  requestConfirmation(request: Omit<McpWriteRequest, 'id'>, signal?: AbortSignal): Promise<boolean> {
    return this.questions.ask({ channels: CHANNELS, payload: request, ofProgram: request.origin !== 'assistant' || request.program !== undefined, signal });
  }

  /** The owner's answer, from the `mcp:write-decision` IPC. */
  resolveDecision(id: number, approved: boolean): void {
    this.questions.answer(id, approved);
  }

  /** The window put the question on the screen. */
  shown(id: number): void {
    this.questions.shown(id);
  }
}
