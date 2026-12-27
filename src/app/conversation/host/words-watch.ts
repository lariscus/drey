/** Follows the words every conversation puts into its composer (SDK 1.174, `ConversationTarget.onWords`), as targets come and go. */
import type { ConversationHostParts } from '../conversation-parts.service';
import type { ConversationPanelApi } from '../panel-api';
import { conversationKeyOf, type DraftStore } from './drafts';
import { conversationKeyOn } from './place';
import type { TargetController } from './targets';

export interface ArrivingHost {
  readonly targets: TargetController;
  readonly drafts: DraftStore;
  /** Writes into the composer on screen; false while no panel shows one. */
  write(text: string): boolean;
}

const before = (words: string, typed: string): string => (typed.trim() === '' ? words : `${words}\n\n${typed}`);

/**
 * Where such words go: the composer of their chat while it is on screen, else that chat's draft; words of no chat (an
 * opening) to the conversation on screen, kept while another target's is. They stand before what he typed, never over it.
 */
export class ArrivingWords {
  private readonly waiting = new Map<string, string>();
  private readonly off: () => void;

  constructor(private readonly host: ArrivingHost) {
    this.off = host.targets.subscribe(() => this.deliver());
  }

  take(targetId: string, words: string, chat?: string): void {
    const { targets, drafts } = this.host;
    const here = targets.activeId() === targetId;
    const key = chat === undefined ? (here ? conversationKeyOn(targets) : null) : conversationKeyOf(targetId, chat, '');
    if (key === null) {
      const waiting = this.waiting.get(targetId);
      this.waiting.set(targetId, waiting === undefined ? words : before(waiting, words));
      return;
    }
    const text = before(words, drafts.text(key));
    if (!here || key !== conversationKeyOn(targets) || !this.host.write(text)) {
      drafts.set(key, text);
    }
  }

  destroy(): void {
    this.off();
  }

  private deliver(): void {
    const id = this.host.targets.activeId();
    const words = this.waiting.get(id);
    if (words !== undefined && this.host.targets.thread() !== null) {
      this.waiting.delete(id);
      this.take(id, words);
    }
  }
}

export class WordsWatch {
  private readonly watched = new Map<string, () => void>();
  private readonly off: () => void;

  constructor(
    api: Pick<ConversationPanelApi, 'conversations'>,
    private readonly parts: Pick<ConversationHostParts, 'targets'>,
    private readonly take: (targetId: string, words: string, chat?: string) => void,
  ) {
    this.off = api.conversations.onTargetsChange(() => this.follow());
    this.follow();
  }

  destroy(): void {
    this.off();
    this.watched.forEach((stop) => stop());
    this.watched.clear();
  }

  private follow(): void {
    const live = this.parts.targets();
    for (const target of live) {
      if (target.onWords !== undefined && !this.watched.has(target.id)) {
        this.watched.set(target.id, target.onWords((words, chat) => this.take(target.id, words, chat)));
      }
    }
    for (const [id, stop] of [...this.watched]) {
      if (!live.some((target) => target.id === id)) {
        stop();
        this.watched.delete(id);
      }
    }
  }
}
