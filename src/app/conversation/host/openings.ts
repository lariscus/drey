/**
 * Which chat each target of the base host shows (D-293). Every move of a target (its first read, a topic, a chat by
 * name, New chat) is one `Opening` with its own number, and the one before it is over. A read belongs to the opening it
 * was started in: its answer settles that one only, and is drawn only while that one is current. Nothing here is kept
 * by target or topic beside which opening is current, so nothing outlives the move it was learnt in.
 */
import type { ConversationRef, ConversationThread } from '../../../../shared/plugin-api/renderer';
import type { ChatAt } from './target-controller';

/** What is known of an opening without an id: nothing yet (`opening`); New chat was called (`asked`); it is one (`new`). */
type OpeningState = 'opening' | 'asked' | 'new';

/** Where a move leads: a chat by its id, a new one, or the newest of the topic. */
export type OpeningTo = { readonly chat: string } | 'new' | 'newest';

export class Opening implements ChatAt {
  /** Its chat, once known; never another one after that. */
  id: string | null;
  state: OpeningState;
  /** The opening that goes on with this new chat, left unsent and come back to. */
  next: Opening | null = null;
  /** The target's token for it while it has no id (`ConversationThread.newChat`): what a message sent in it names. */
  newChat: string | undefined;
  /** Resolves once he, or the target, went on to another chat. */
  readonly left: Promise<void>;
  /** A message sent in it is on its way or being answered. */
  underWay = false;
  private leaves: () => void = () => undefined;
  /** A turn went out in it: until it has an id, nobody can say what that turn read, also when it failed. */
  sent = false;
  unclear = false;
  /** The call that takes the target there; null once it is over. Until then the target may still be in another chat. */
  arriving: Promise<void> | null = null;
  /** The chat's thread is being read again; null once that is over. */
  rereading: Promise<void> | null = null;
  /** The thread changed while it was being read: one more read follows. */
  changedMeanwhile = false;

  constructor(
    readonly no: number,
    readonly target: string,
    public work: string,
    to: OpeningTo,
  ) {
    this.id = typeof to === 'string' ? null : to.chat;
    this.state = to === 'new' ? 'asked' : 'opening';
    this.left = new Promise((resolve) => (this.leaves = resolve));
  }

  /** Another chat of the target is current from here on. */
  leave(): void {
    this.leaves();
  }

  /** The chat as a message sent in it names it. */
  get ref(): ConversationRef {
    return { id: this.id, ...(this.id !== null || this.newChat === undefined ? {} : { newChat: this.newChat }) };
  }

  /** `there` takes the target to this chat; resolves once it is over, however it went. */
  arrive(there: Promise<unknown>): Promise<void> {
    const over = (): void => {
      this.arriving = null;
    };
    this.arriving = there.then(over, over);
    return this.arriving;
  }

  get isNew(): boolean {
    return this.id === null && this.state === 'new';
  }

  get mayStay(): boolean {
    return this.isNew && !this.sent;
  }
}

export class Openings {
  private readonly current = new Map<string, Opening>();
  private readonly all = new Map<number, Opening>();
  /** Counts on from the clock, so an opening of this run never has the number of one whose draft an earlier run left. */
  private count = Date.now();

  constructor(
    private readonly topic: (target: string) => string,
    /** The target runs a turn by itself. */
    private readonly runs: (target: string) => boolean,
  ) {}

  has(target: string): boolean {
    return this.current.has(target);
  }

  at(target: string): Opening {
    return this.current.get(target) ?? this.move(target, 'newest');
  }

  move(target: string, to: OpeningTo, topic = this.topic(target)): Opening {
    const opening = new Opening(++this.count, target, topic, to);
    this.current.get(target)?.leave();
    this.current.set(target, opening);
    this.all.set(opening.no, opening);
    return opening;
  }

  isCurrent(opening: Opening): boolean {
    return this.current.get(opening.target) === opening;
  }

  /** The opening `no` of this run, or the one that goes on with its unsent chat. */
  byNumber(no: number): Opening | null {
    let opening = this.all.get(no) ?? null;
    while (opening !== null && opening.id === null && opening.next !== null) {
      opening = opening.next;
    }
    return opening;
  }

  /**
   * The new chats without a message that `opening`, a new chat too, goes on with: those of its target and work this run
   * left. One a message is on its way in is not among them.
   */
  adopt(opening: Opening): void {
    if (!opening.isNew) {
      return;
    }
    for (const left of this.all.values()) {
      if (left !== opening && left.next === null && left.isNew && !left.underWay && left.target === opening.target && left.work === opening.work) {
        this.goOn(left.no, opening);
      }
    }
  }

  /** The new chat `no`, which got no id, goes on in `opening`. */
  goOn(no: number, opening: Opening): void {
    const left = this.byNumber(no);
    if (left !== null && left !== opening && left.isNew) {
      left.next = opening;
      opening.sent ||= left.sent;
      opening.unclear ||= left.unclear;
    }
  }

  /**
   * A call on the target starts now in `opening`; what takes its answer, true when that is drawn. `own`: the call is the
   * move itself or a turn sent in it, so an id it names is this opening's chat, also the one he left where
   * the target could not begin a new one.
   */
  asks(opening: Opening, own = false): (thread: ConversationThread) => boolean {
    return (thread) => {
      const drawn = this.isCurrent(opening);
      if (thread.id === null && opening.id === null) {
        opening.newChat = thread.newChat;
      }
      if (thread.unread !== true) {
        this.settle(opening, thread, own);
      }
      return drawn;
    };
  }

  private settle(opening: Opening, thread: ConversationThread, own: boolean): void {
    const { id } = thread;
    if (id === opening.id && id !== null) {
      return;
    }
    if (opening.id === null && id === null) {
      opening.state = 'new';
      opening.newChat = thread.newChat;
      opening.sent ||= this.runs(opening.target);
      opening.work = thread.boundTo ?? opening.work;
      this.adopt(this.at(opening.target)); // it, or the new chat he went on to before this one answered
    } else if (opening.id === null && (own || opening.state === 'opening' || opening.sent)) {
      opening.id = id;
    } else if (this.isCurrent(opening)) {
      // The target went to another chat by itself (a card's Open, one it could not open): a move like any other.
      const moved = this.move(opening.target, id === null ? 'new' : { chat: id });
      if (id === null) {
        this.settle(moved, thread, own);
      }
    }
  }
}
