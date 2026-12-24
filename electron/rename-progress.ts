import type { RenameLinksProgress } from '../shared/ipc-api';
import type { RenameWatch } from '../shared/link-rewrite/rewriter';

/** How often a rename's progress is pushed at most (req-792): calm, yet it visibly moves. */
export const RENAME_PROGRESS_INTERVAL_MS = 150;

/**
 * The link-keeping renames in flight (req-792): each gets a watch that
 * pushes its progress at most every {@link RENAME_PROGRESS_INTERVAL_MS}
 * (the last count always goes out) and answers whether the owner
 * cancelled it. A rename without an `opId` gets a silent watch. An id is
 * the asking window's own (a counter per window): every operation is
 * keyed by the window too, so two windows never cancel or end each
 * other's rename (D-161 review).
 */
export class RenameProgressRegistry {
  private readonly active = new Set<string>();
  private readonly cancelled = new Set<string>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  watch(windowId: number, opId: string | undefined, send: (progress: RenameLinksProgress) => void): RenameWatch {
    if (opId === undefined) {
      return { progress: () => undefined, cancelled: () => false };
    }
    const key = keyOf(windowId, opId);
    this.active.add(key);
    let last = -Infinity;
    let lastPhase: RenameLinksProgress['phase'] | null = null;
    return {
      progress: (phase, done, total) => {
        const at = this.now();
        if (phase === lastPhase && done < total && at - last < RENAME_PROGRESS_INTERVAL_MS) {
          return;
        }
        last = at;
        lastPhase = phase;
        send({ opId, phase, done, total });
      },
      cancelled: () => this.cancelled.has(key),
    };
  }

  /** A cancel for a rename that is no longer running is dropped. */
  cancel(windowId: number, opId: string): void {
    const key = keyOf(windowId, opId);
    if (this.active.has(key)) {
      this.cancelled.add(key);
    }
  }

  /** The rename is over: its cancel is forgotten. */
  end(windowId: number, opId: string | undefined): void {
    if (opId !== undefined) {
      const key = keyOf(windowId, opId);
      this.active.delete(key);
      this.cancelled.delete(key);
    }
  }
}

function keyOf(windowId: number, opId: string): string {
  return `${windowId}:${opId}`;
}
