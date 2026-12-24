/**
 * Listens to every registered target (split from `targets.ts`, req-940): its thread changed on its own (SDK 1.43), its
 * answer grew (SDK 1.63), it has news (SDK 1.67). `follow` takes up new targets and lets go of those that went.
 */
import type { ConversationTarget } from '../../../../shared/plugin-api/renderer';
import type { TargetState } from './target-state';

/** The most often the thread repaints for a streamed answer. */
const LIVE_PAINT_MS = 100;

type Watched = Map<string, () => void>;

export class TargetWatch {
  private readonly threads: Watched = new Map();
  private readonly live: Watched = new Map();
  private readonly attention: Watched = new Map();
  private livePaint: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly state: TargetState) {}

  follow(): void {
    const targets = this.state.all();
    take(this.threads, targets, (target) => target.onThreadChange?.(() => void this.state.readAgain(target.id)));
    take(this.live, targets, (target) => target.onLiveChange?.(() => this.paintSoon(target.id)));
    take(this.attention, targets, (target) => target.onAttentionChange?.(() => this.state.notify()));
  }

  destroy(): void {
    for (const watched of [this.threads, this.live, this.attention]) {
      watched.forEach((off) => off());
      watched.clear();
    }
    if (this.livePaint !== null) {
      clearTimeout(this.livePaint);
    }
  }

  /** The deltas arrive per token: the view repaints at most every `LIVE_PAINT_MS`. */
  private paintSoon(id: string): void {
    if (this.state.isBusy(id) && this.livePaint === null) {
      this.livePaint = setTimeout(() => {
        this.livePaint = null;
        this.state.notify();
      }, LIVE_PAINT_MS);
    }
  }
}

/** Listens to the targets not listened to yet, and stops where a target went away. */
function take(watched: Watched, targets: readonly ConversationTarget[], listen: (target: ConversationTarget) => (() => void) | undefined): void {
  for (const target of targets) {
    const off = watched.has(target.id) ? undefined : listen(target);
    if (off !== undefined) {
      watched.set(target.id, off);
    }
  }
  for (const [id, off] of [...watched]) {
    if (!targets.some((target) => target.id === id)) {
      off();
      watched.delete(id);
    }
  }
}
