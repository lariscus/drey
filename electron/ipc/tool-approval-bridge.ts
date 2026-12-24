import { BrowserWindow } from 'electron';
import { IPC_CHANNELS, ToolApprovalRequest } from '../../shared/ipc-api';

/**
 * The main<->renderer bridge for approving one external tool call
 * (milestone 63, ADR-0063), built like `McpWriteBridge`: the toolbox calls
 * `request`, which pushes `tools:approval-request` and parks a promise;
 * the renderer's `tools:approval-decision` resolves it. No renderer or no
 * answer in time means the call does not run. A question nobody waits for any more (Stop, or no answer in time) is
 * taken back from the window (`tools:approval-withdrawn`).
 */
export class ToolApprovalBridge {
  private readonly pending = new Map<number, (approved: boolean) => void>();
  private seq = 0;
  private static readonly TIMEOUT_MS = 120_000;

  constructor(private readonly getMainWindow: () => BrowserWindow | null) {}

  request(request: Omit<ToolApprovalRequest, 'id'>, signal?: AbortSignal): Promise<boolean> {
    const wc = this.getMainWindow()?.webContents;
    if (!wc) {
      return Promise.resolve(false);
    }
    const id = ++this.seq;
    return new Promise<boolean>((resolve) => {
      const done = (approved: boolean): void => {
        if (this.pending.delete(id)) {
          clearTimeout(timer);
          signal?.removeEventListener('abort', withdraw);
          resolve(approved);
        }
      };
      const withdraw = (): void => {
        done(false);
        if (!wc.isDestroyed()) {
          wc.send(IPC_CHANNELS.toolsApprovalWithdrawn, id);
        }
      };
      const timer = setTimeout(withdraw, ToolApprovalBridge.TIMEOUT_MS);
      signal?.addEventListener('abort', withdraw, { once: true });
      this.pending.set(id, done);
      wc.send(IPC_CHANNELS.toolsApprovalRequest, { id, ...request });
    });
  }

  resolveDecision(id: number, approved: boolean): void {
    this.pending.get(id)?.(approved);
  }
}
