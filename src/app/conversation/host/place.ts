/**
 * Where the panel's chat is (req-945 B2; req-697, concept D3, from the Assistant's `chat-place.ts`): the chat never
 * switches by itself. It is placed once, at the start — on the target that keeps the day, else on the general chat —
 * and again only while the owner has not touched it and the day's holder came later; after that only he moves it: the
 * list, New chat, a `conversations.select` he clicked. req-693 (concept D30): a move on purpose remembers the chat he
 * came from, one step deep — the head's back arrow leads there and then goes.
 */
import { holderOf, isNewKey, keyOfChat, openingOf } from './draft-key';
import type { DraftStore } from './drafts';
import type { TargetController } from './targets';
import { MODEL_TARGET } from './targets-model';

/** One chat, wherever it is: its target, its topic there, its thread (null: a fresh, unsent one, `fresh` is its `ChatAt.no`). */
export interface ChatSpot {
  readonly holder: string;
  readonly topic: string | null;
  readonly thread: string | null;
  readonly fresh: number;
}

/** What a move names: `chat` undefined = the target's newest on `topic`; null = a new one; else that chat. */
export interface ChatWish {
  readonly holder: string;
  readonly topic?: string | undefined;
  readonly chat?: string | null | undefined;
}

const sameChat = (a: ChatSpot, b: ChatSpot): boolean => a.holder === b.holder && a.topic === b.topic && a.thread === b.thread;

/** The conversation on screen as the drafts key it: the target and its chat, else the move that led to one without an id. */
export function conversationKeyOn(targets: TargetController): string {
  return keyOfChat(targets.activeId(), targets.chat());
}

/** Where the words of `key` belong: the chat its opening led to, or its turn made, once that is known; else where they are. */
export function homeOf(targets: Pick<TargetController, 'opened'>, key: string): string {
  const chat = isNewKey(key) ? targets.opened(openingOf(key)) : null;
  return chat === null ? key : keyOfChat(holderOf(key), chat);
}

export class ChatPlace {
  private placed: string | null = null;
  private settled = false;
  private cameFrom: ChatSpot | null = null;

  constructor(
    private readonly targets: TargetController,
    private readonly drafts: DraftStore,
  ) {}

  /** Places the panel at the start; a later call moves it only while nobody began and the holder is not there yet. */
  start(): void {
    const holder = this.targets.dayHolder();
    const here = this.targets.activeId();
    if (holder === null || (this.placed !== null && here === this.placed && (this.settled || here === holder))) {
      return;
    }
    if (here !== MODEL_TARGET && (this.targets.busy() || this.drafts.text(conversationKeyOn(this.targets)).trim() !== '')) {
      this.settled = true; // he began before the start was placed: leave it
      return;
    }
    this.placed = holder;
    this.targets.select(holder, undefined, true);
  }

  /** The owner sent a message here: no longer the start's to place. */
  sent(): void {
    this.settled = true;
  }

  /** A move on purpose: the chat on screen is the one he came from. */
  async go(wish: ChatWish): Promise<void> {
    this.leave();
    this.placed = wish.holder;
    if (wish.chat === null) {
      await this.targets.openNew(wish.holder);
    } else if (wish.chat === undefined) {
      this.targets.request(wish.holder, wish.topic, true);
    } else {
      await this.targets.openChat(wish.holder, wish.topic, wish.chat);
    }
  }

  /** New chat on the conversation on screen. */
  async fresh(): Promise<void> {
    this.leave();
    await this.targets.newThread();
  }

  /** The chat he came from while another is on screen; null = no arrow. */
  previous(): ChatSpot | null {
    const now = this.spot();
    const from = this.from();
    return from === null || now === null || sameChat(from, now) ? null : from;
  }

  /** The chat he came from, by its id once a message he sent there gave it one. */
  private from(): ChatSpot | null {
    const { cameFrom } = this;
    return cameFrom === null ? null : { ...cameFrom, thread: cameFrom.thread ?? this.targets.opened(cameFrom.fresh)?.id ?? null };
  }

  /** Back to it; the arrow goes (one step deep). */
  async back(): Promise<void> {
    const to = this.from();
    this.cameFrom = null;
    if (to === null) {
      return;
    }
    this.placed = to.holder;
    if (to.thread === null && (to.topic === null || this.targets.opened(to.fresh)?.isNew === true)) {
      await this.targets.openNew(to.holder, to.topic ?? undefined); // his unsent words are there
    } else {
      await this.targets.openChat(to.holder, to.topic ?? undefined, to.thread);
    }
  }

  private spot(): ChatSpot | null {
    const holder = this.targets.activeId();
    const topic = this.targets.topic();
    const chat = this.targets.chat();
    if (holder === MODEL_TARGET || (chat.id === null && !chat.isNew && topic === null)) {
      return null; // a chat not read yet cannot be come back to without a topic
    }
    return { holder, topic, thread: chat.id, fresh: chat.no };
  }

  private leave(): void {
    this.settled = true;
    this.cameFrom = this.spot();
  }
}
