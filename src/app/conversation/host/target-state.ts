/**
 * What the base host keeps of the conversations it draws (split from `targets.ts`, req-940): which one is on screen,
 * the thread of each, what works on it and since when. It calls a target only to read or replace a thread.
 */
import type { ConversationMessage, ConversationTarget, ConversationThread, DreyPluginApi, TurnHandle } from '../../../../shared/plugin-api/renderer';
import { Openings, type Opening, type OpeningTo } from './openings';
import { MODEL_TARGET } from './targets-model';

/** A call that answers with the thread as it is then. */
export type ThreadCall = (target: ConversationTarget) => Promise<ConversationThread>;

export class TargetState {
  /** `model` or a registered target's id. */
  active = MODEL_TARGET;
  readonly threads = new Map<string, ConversationThread>();
  /** The owner's words on their way, by target; empty for any other work. */
  readonly working = new Map<string, string>();
  /** req-878: the turn of each target's message under way, for Stop. */
  readonly turns = new Map<string, TurnHandle>();
  /** req-939: the send still being prepared (the chip's vaults, the reference), by target; Stop aborts it. */
  readonly preparing = new Map<string, AbortController>();
  /**
   * Review of B2: why the owner's last message of a conversation was not taken once he had opened another of its chats,
   * as the error line of the one on screen — until he sends, dismisses it or opens a chat. Only his own sends say it.
   */
  readonly refusals = new Map<string, string>();
  /** req-941: when each target's work began, for the working line's clock. */
  private readonly since = new Map<string, number>();
  /** Which chat each target shows (D-293). */
  readonly openings = new Openings((id) => this.byId(id)?.topic?.() ?? '', (id) => this.holds(id));
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly i18n: DreyPluginApi['i18n'],
    readonly all: () => readonly ConversationTarget[],
  ) {}

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify(): void {
    for (const listener of [...this.listeners]) {
      listener();
    }
  }

  clear(): void {
    this.listeners.clear();
  }

  byId(id: string): ConversationTarget | null {
    return this.all().find((target) => target.id === id) ?? null;
  }

  /** The target on screen; null for the model. */
  onScreen(): ConversationTarget | null {
    return this.active === MODEL_TARGET ? null : this.byId(this.active);
  }

  /** SDK 1.174: the turn a conversation runs by itself (a Retry, an answered question), or null. */
  ownTurn(id: string): ReturnType<NonNullable<ConversationTarget['running']>> {
    return this.byId(id)?.running?.() ?? null;
  }

  /** The conversation runs a turn itself and stays in its chat meanwhile. */
  holds(id: string): boolean {
    const turn = this.ownTurn(id);
    return turn !== null && turn.elsewhere !== true;
  }

  isBusy(id: string): boolean {
    return this.working.has(id) || this.ownTurn(id) !== null;
  }

  /** A turn keeps the target in its chat, or a call on it: a message still being prepared is none, and a move ends that. */
  isRunning(id: string): boolean {
    return (this.working.has(id) || this.holds(id)) && !this.preparing.has(id);
  }

  busySince(id: string): number | null {
    return this.since.get(id) ?? this.ownTurn(id)?.since ?? null;
  }

  stoppable(id: string): boolean {
    return this.preparing.has(id) || (this.turns.has(id) && this.byId(id)?.stops === true) || this.ownTurn(id) !== null;
  }

  /** Stop: the send being prepared, else the base's turn, else the one the conversation runs by itself. */
  stop(id: string): void {
    const stopper = this.preparing.get(id);
    const turn = this.turns.get(id);
    if (stopper !== undefined) {
      stopper.abort();
    } else if (turn !== undefined) {
      turn.cancel();
    } else {
      this.ownTurn(id)?.stop();
    }
  }

  begin(id: string, words: string): void {
    this.working.set(id, words);
    this.since.set(id, Date.now());
    this.notify();
  }

  end(id: string): void {
    this.turns.delete(id);
    this.working.delete(id);
    this.since.delete(id);
    this.notify();
  }

  /** Draws `thread` on the target. */
  show(id: string, thread: ConversationThread): void {
    this.threads.set(id, thread);
    this.notify();
  }

  /** Reads the target's thread unless it is there or on its way; one that could not be read is read again. */
  load(id: string): void {
    const target = this.byId(id);
    if (target !== null && (this.threads.get(id)?.unread ?? !this.threads.has(id)) && this.openings.at(id).arriving === null) {
      void this.read(this.openings.at(id), () => target.thread());
    }
  }

  /** D-293: the target moves: what was on screen goes at once, so nothing typed from here on is about it. */
  move(id: string, ...to: [OpeningTo, string?]): Opening {
    this.threads.delete(id);
    return this.openings.move(id, ...to);
  }

  /** req-396: another topic is another chat: its thread replaces the one shown. */
  turnTo(id: string, topic: string, setTopic: () => Promise<ConversationThread>): Promise<void> {
    return this.read(this.move(id, 'newest', topic), setTopic);
  }

  /**
   * Reads the thread again, the target's chat having changed by itself. A read under way may have been answered before
   * the change: one more follows it, however many changes come meanwhile.
   */
  async readAgain(id: string): Promise<void> {
    if (!this.openings.has(id)) {
      return;
    }
    const opening = this.openings.at(id);
    const running = opening.arriving ?? opening.rereading;
    if (running === null) {
      opening.rereading = this.reread(id).finally(() => (opening.rereading = null));
      await opening.rereading;
    } else if (!opening.changedMeanwhile) {
      opening.changedMeanwhile = true;
      await running.catch(() => undefined);
      opening.changedMeanwhile = false;
      await this.readAgain(id);
    }
  }

  private async reread(id: string): Promise<void> {
    const target = this.byId(id);
    // Never replace the thread under a send that is still on its way; a conversation that runs its turn itself
    // (`sendTurn`) keeps the thread current throughout.
    const held = (): boolean => this.working.has(id) && target?.sendTurn === undefined;
    if (target === null || held() || !this.threads.has(id)) {
      return;
    }
    const answered = this.openings.asks(this.openings.at(id));
    const thread = await target.thread().catch(() => null);
    if (thread !== null && !held() && answered(thread)) {
      this.show(id, thread);
    }
  }

  /**
   * Runs `call` in `opening` and takes the thread it answers; a call that fails is the thread's last message. An
   * opening left meanwhile learns its chat and draws nothing. `own`: see `Openings.asks`.
   */
  async run(id: string, call: ThreadCall, opening = this.openings.at(id), own = false): Promise<void> {
    const target = this.byId(id);
    if (target === null) {
      return;
    }
    const answered = this.openings.asks(opening, own);
    try {
      const thread = await call(target);
      if (answered(thread)) {
        this.show(id, thread);
      }
    } catch (error) {
      if (this.openings.isCurrent(opening)) {
        const current = this.threads.get(id) ?? this.unreadThread(opening.id);
        const failed: ConversationMessage = { id: 'error', role: 'agent', text: '', error: { title: this.i18n.t('conversation.target.no_answer'), lines: [wordsOf(error)] } };
        this.show(id, { ...current, messages: [...current.messages, failed] });
      }
    }
  }

  /** `run`, one at a time: nothing else runs on the target while it does (review of req-941). */
  async exclusive(id: string, call: ThreadCall): Promise<void> {
    if (id === MODEL_TARGET || this.isBusy(id)) {
      return;
    }
    this.begin(id, '');
    try {
      await this.run(id, call);
    } finally {
      this.end(id);
    }
  }

  /** The active target's thread as it is drawn: the owner's words on their way, then the answer being written. */
  shown(): ConversationThread | null {
    const id = this.active;
    const read = this.threads.get(id);
    if (read === undefined) {
      return null;
    }
    const thread = this.withRefusal(id, read);
    const pending = this.working.get(id);
    if (pending === undefined && this.ownTurn(id) === null) {
      return thread;
    }
    // SDK 1.63; since SDK 1.133 (req-778) possibly a list: the turn's step lines, then that answer.
    const answer = this.byId(id)?.live?.() ?? null;
    const messages: ConversationMessage[] = [
      ...thread.messages,
      ...(pending === undefined || pending === '' ? [] : [{ id: 'pending', role: 'user' as const, text: pending }]),
      ...liveMessagesOf(answer),
    ];
    return messages.length === thread.messages.length ? thread : { ...thread, messages };
  }

  private withRefusal(id: string, thread: ConversationThread): ConversationThread {
    const words = this.refusals.get(id);
    return words === undefined || thread.error !== undefined ? thread : { ...thread, error: { title: words, lines: [] } };
  }

  private read(opening: Opening, call: () => Promise<ConversationThread>): Promise<void> {
    const answered = this.openings.asks(opening);
    const reading = (async () => call())().catch(() => this.unreadThread(null));
    return opening.arrive(
      reading.then((thread) => {
        if (answered(thread)) {
          this.show(opening.target, thread);
        }
      }),
    ).then(() => this.notify());
  }

  /** The thread of a chat that could not be read: never a new chat (D-293). */
  private unreadThread(id: string | null): ConversationThread {
    return { id, unread: true, title: this.i18n.t('conversation.head.new_chat'), messages: [] };
  }
}

export function wordsOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** What a target's `live()` answers as messages in order: none, the one (SDK 1.63), or the list (SDK 1.133, req-778). */
function liveMessagesOf(answer: ConversationMessage | readonly ConversationMessage[] | null): readonly ConversationMessage[] {
  if (answer === null) {
    return [];
  }
  return isMessageList(answer) ? answer : [answer];
}

function isMessageList(answer: ConversationMessage | readonly ConversationMessage[]): answer is readonly ConversationMessage[] {
  return Array.isArray(answer);
}
