import { BrowserWindow } from 'electron';
import { ExitDecision, IPC_CHANNELS } from '../../shared/ipc-api';

/**
 * The main<->renderer bridge of the question before the window closes: main
 * pushes an `exit:confirm-request`, the page answers with `exit:decision`.
 * Only the page knows what is unsaved, so whether it is asked depends on
 * whether it can answer:
 *
 * - **A page that listens is always asked, without a time limit.** A limit
 *   would decide while the person reads the question.
 * - **A page without a listener is never waited for**: one that still loads,
 *   one whose process has gone, and no page at all. The answer is `discard`
 *   at once, also for a question already asked when the page goes. Nothing
 *   is lost with that beyond what a crash loses: a page that loads has no
 *   unsaved text yet, and the text of the one before is in the session
 *   backups (ADR-0043).
 *
 * The page reports its listener itself (`exit:listener-ready`); that it went
 * is told by the window (`MainWindowHost`). A page that is there but hangs
 * counts as listening.
 */
export class ExitBridge {
  private readonly pending = new Map<number, (decision: ExitDecision) => void>();
  private seq = 0;
  private rendererReady = false;

  constructor(private readonly getMainWindow: () => BrowserWindow | null) {}

  /** The page's exit listener exists: from here on a close asks it. */
  onRendererReady(): void {
    this.rendererReady = true;
  }

  /** The page with the listener is gone, and with it every answer it owed. */
  onRendererGone(): void {
    this.rendererReady = false;
    const owed = [...this.pending.values()];
    this.pending.clear();
    owed.forEach((resolve) => resolve('discard'));
  }

  /** Asks the page; resolves with its decision. */
  requestDecision(): Promise<ExitDecision> {
    const wc = this.getMainWindow()?.webContents;
    if (!wc || !this.rendererReady) {
      return Promise.resolve('discard');
    }
    const id = ++this.seq;
    return new Promise<ExitDecision>((resolve) => {
      this.pending.set(id, resolve);
      wc.send(IPC_CHANNELS.exitConfirmRequest, { id });
    });
  }

  /** The page's answer, from the `exit:decision` IPC. */
  resolveDecision(id: number, decision: ExitDecision): void {
    const resolver = this.pending.get(id);
    this.pending.delete(id);
    resolver?.(decision);
  }
}
