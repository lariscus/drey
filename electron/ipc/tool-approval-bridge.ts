import type { BrowserWindow } from 'electron';
import { IPC_CHANNELS, type ToolApprovalRequest } from '../../shared/ipc-api';
import { OwnerQuestions } from './owner-questions';

const CHANNELS = { ask: IPC_CHANNELS.toolsApprovalRequest, withdraw: IPC_CHANNELS.toolsApprovalWithdrawn };

/**
 * Asks the owner about one external tool call (ADR-0063), a move or a deletion. How long it waits, and what ends it:
 * {@link OwnerQuestions}.
 */
export class ToolApprovalBridge {
  private readonly questions: OwnerQuestions;

  constructor(getMainWindow: () => BrowserWindow | null) {
    this.questions = new OwnerQuestions(() => getMainWindow()?.webContents ?? null);
  }

  request(request: Omit<ToolApprovalRequest, 'id'>, signal?: AbortSignal): Promise<boolean> {
    return this.questions.ask({ channels: CHANNELS, payload: request, ofProgram: request.program !== undefined, signal });
  }

  resolveDecision(id: number, approved: boolean): void {
    this.questions.answer(id, approved);
  }

  /** The window put the question on the screen. */
  shown(id: number): void {
    this.questions.shown(id);
  }
}
