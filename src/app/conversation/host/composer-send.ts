/**
 * What the base composer sends (req-945 B1/B2, the reviews of B1 and of B2's first commit): the words with the parts
 * of the conversation on screen, the attachments of a target that keeps none itself, and the queue (req-464): what he
 * sends while the conversation works goes out after. Every conversation queues: Pia still works for a moment after her
 * answer stands, and a message refused then came back into the input without a word (D-307).
 *
 * The queue belongs to the conversation it was typed in (its key names the target, the chat, and a new chat's own
 * token). Each send is a flight: Stop marks it, and the target tells it which chat the turn landed in (`landed`: a new
 * chat's first turn names its new id). When the turn is in, the queue goes out only where it landed while that chat is
 * on screen; anywhere else it goes back to that chat's draft — never to a chat or target shown meanwhile. A Stop with a
 * message waiting gives only that back and the turn runs on; the next one ends the turn; a turn not taken gives back the words, the queue and what was typed
 * meanwhile. A send never rejects here, and a composer that is gone sends nothing and still gives every word back.
 */
import type { ContextChipId, ConversationComposer, TurnAttachment } from '../../../../shared/plugin-api/renderer';
import { attachmentKey } from '../../../../shared/conversation';
import { landedKey, type DraftStore } from './drafts';
import { homeOf } from './place';
import { afterTurn, QueuedMessage } from './queued-message';
import { sendButtonMode, type SendButtonMode } from './send-button';
import type { TargetController } from './targets';

/** What the sender reads of the composer around it. */
export interface SenderHost {
  readonly targets: TargetController;
  readonly drafts: DraftStore;
  /** The conversation on screen (`conversationKeyOf`). */
  key(): string;
  /** What the input holds now. */
  typed(): string;
  setText(text: string): void;
  chips(): readonly ContextChipId[];
  /** Something the chips or the Send button show changed. */
  changed(): void;
}

/** One send: Stop marks it; the target names the chat it landed in. */
interface Flight {
  stopped: boolean;
  landed: string | null;
}

/** The conversation a queue and its running send belong to. */
interface Slot {
  key: string;
  readonly queue: QueuedMessage;
  flight: Flight | null;
}

/** What rode one send, for what follows it. */
interface Sent {
  readonly message: string;
  readonly taken: boolean;
  readonly own: ConversationComposer | null;
  readonly attachments: readonly TurnAttachment[];
}

const joined = (...parts: readonly (string | null)[]): string =>
  parts
    .map((part) => (part ?? '').trim())
    .filter((part) => part !== '')
    .join('\n\n');

const slotFor = (key: string): Slot => ({ key, queue: new QueuedMessage(), flight: null });

export class ComposerSender {
  private readonly attachedByKey = new Map<string, readonly TurnAttachment[]>();
  private slot: Slot;
  private destroyed = false;
  /** What the input held right after a Stop gave the queue back; until he edits it the button stays Stop. */
  private givenBack: string | null = null;
  /** The sends on their way, in every conversation of this composer. */
  private flights = 0;

  constructor(private readonly host: SenderHost) {
    this.slot = slotFor(host.key());
  }

  /** The parts the conversation on screen keeps itself, or a guest's; null = this composer keeps its attachments. */
  side(): ConversationComposer | null {
    return this.host.targets.side();
  }

  attached(): readonly TurnAttachment[] {
    return this.side()?.attachments() ?? this.attachedByKey.get(this.host.key()) ?? [];
  }

  attach(attachment: TurnAttachment): void {
    const own = this.side();
    if (own !== null) {
      own.attach(attachment);
    } else if (!this.attached().some((one) => attachmentKey(one) === attachmentKey(attachment))) {
      this.attachedByKey.set(this.host.key(), [...this.attached(), attachment]);
    }
  }

  detach(attachment: TurnAttachment): void {
    const own = this.side();
    if (own !== null) {
      own.detach(attachment);
    } else {
      this.attachedByKey.set(this.host.key(), this.attached().filter((one) => attachmentKey(one) !== attachmentKey(attachment)));
    }
  }

  /** The queued message of the conversation on screen, or null. */
  queued(): string | null {
    return this.slot.key === this.host.key() ? this.slot.queue.peek() : null;
  }

  dropQueued(): void {
    this.slot.queue.clear();
  }

  /**
   * Another conversation is on screen. A slot whose send still runs keeps its queue until its turn is in (then it knows
   * where it landed); one with nothing running gives its queue back to its draft at once. Still the same one: what
   * queued behind a turn the conversation ran itself (a Retry, SDK 1.174) goes out once that turn is in.
   */
  follow(): void {
    const key = this.host.key();
    if (key === this.slot.key) {
      if (this.flights === 0) {
        this.sendWaiting();
      }
      return;
    }
    if (this.slot.flight === null) {
      if (this.bornHere(key)) {
        this.bring(this.slot.key, key);
        this.slot = { key, queue: this.slot.queue, flight: null };
        return;
      }
      this.giveBack(this.slot.key, this.slot.queue.take());
    }
    // What he attached before anybody knew which chat this is, or in the unsent one he comes back to, is this chat's.
    [...this.attachedByKey.keys()].filter((from) => homeOf(this.host.targets, from) === key).forEach((from) => this.bring(from, key));
    this.givenBack = null;
    this.slot = slotFor(key);
  }

  /**
   * The new chat on screen got its id from a turn the conversation runs itself (a chat begun with its first message,
   * SDK 1.174): no send of this composer is told where it landed. While it runs such a turn it opens no other chat.
   */
  private bornHere(key: string): boolean {
    return homeOf(this.host.targets, this.slot.key) === key && (this.host.targets.active()?.running?.() ?? null) !== null;
  }

  /** The words the owner sent: queued while the conversation works, else sent now. */
  submit(message: string): void {
    this.givenBack = null;
    if (this.host.targets.busy()) {
      this.slot.queue.add(message);
      this.host.changed();
    } else {
      this.sendNow(this.slot, message);
    }
    this.side()?.sent?.();
  }

  /** Stop, one step at a time: what waits comes back first and the turn runs on; with nothing waiting the turn ends. */
  stop(): void {
    if (this.queued() !== null) {
      this.giveBack(this.slot.key, this.slot.queue.take());
      this.givenBack = this.host.typed();
      this.host.changed();
      return;
    }
    if (this.slot.flight !== null) {
      this.slot.flight.stopped = true;
    }
    this.host.targets.stop();
  }

  mode(): SendButtonMode {
    const targets = this.host.targets;
    return sendButtonMode({ busy: targets.busy(), stops: targets.stoppable(), hasText: this.hasNewText() });
  }

  /** Words to send; the ones a Stop just gave back count once he edits them, so the next click stops the turn. */
  private hasNewText(): boolean {
    const typed = this.host.typed();
    return typed.trim() !== '' && typed !== this.givenBack;
  }

  /** The composer goes away: what queued goes back to its draft; a send still running gives back what it must later. */
  destroy(): void {
    if (this.slot.flight === null) {
      this.giveBack(this.slot.key, this.slot.queue.take());
    }
    this.destroyed = true;
  }

  private sendNow(slot: Slot, message: string): void {
    const flight: Flight = { stopped: false, landed: null };
    slot.flight = flight;
    this.flights += 1;
    const own = this.side();
    const attachments = this.attached();
    const selection = own?.selection() ?? null;
    const options = {
      chips: this.host.chips(),
      typed: this.host.drafts.words.of(message),
      note: own?.note() ?? null,
      noteVault: own?.noteVault?.() ?? null,
      attachments,
      landed: (chatId: string | null): void => {
        flight.landed = chatId;
      },
      ...(own === null ? {} : { selection: selection === null ? null : { text: selection.text, path: own.note(), ...selection.file } }),
      ...(own?.reference === undefined ? {} : { reference: own.reference() }),
    };
    void this.host.targets
      .send(message, options)
      .then(
        (taken) => taken,
        () => false,
      )
      .then((taken) => this.settle(slot, flight, { message, taken, own, attachments }));
  }

  /** The turn is in: where it landed decides where the words and the queue go. */
  private settle(slot: Slot, flight: Flight, sent: Sent): void {
    slot.flight = null;
    this.flights -= 1;
    const key = homeOf(this.host.targets, landedKey(slot.key, flight.landed));
    if (sent.taken) {
      this.takeOff(slot.key, sent);
    }
    const queued = slot.queue.take();
    const here = !this.destroyed && key === this.host.key() && (slot === this.slot || this.slot.flight === null);
    if (!here) {
      // Not on screen (or gone): nothing goes out; the words a turn did not take and the queue wait in that chat's draft.
      this.giveBack(key, joined(sent.taken ? null : sent.message, queued));
      if (!this.destroyed) {
        this.sendWaiting();
        this.host.changed();
      }
      return;
    }
    // On screen (the new chat with its id, or the chat shown again): what was queued there meanwhile follows.
    const meanwhile = slot === this.slot ? null : this.slot.queue.take();
    this.bring(slot.key, key);
    this.slot = { key, queue: this.slot.queue, flight: null };
    this.next(sent, flight.stopped, joined(queued, meanwhile));
  }

  /** What follows a turn of the conversation on screen. */
  private next(sent: Sent, stopped: boolean, queued: string): void {
    const waiting = queued === '' ? null : queued;
    const after = afterTurn(sent.taken && !stopped, sent.message, waiting, this.host.typed());
    // A Stop gives back what queued, never the words the turn took.
    const restore = sent.taken && stopped ? joined(waiting, this.host.typed()) : after.restore;
    if (restore !== null && restore !== this.host.typed()) {
      this.host.setText(restore);
    }
    this.host.changed();
    if (after.send !== null) {
      this.sendNow(this.slot, after.send);
    }
  }

  /** What was queued on screen behind another chat's turn goes out once that turn is in. */
  private sendWaiting(): void {
    if (this.slot.flight !== null || this.host.targets.busy()) {
      return;
    }
    const waiting = this.slot.queue.take();
    if (waiting !== null) {
      this.sendNow(this.slot, waiting);
    }
  }

  /** What he attached while a new chat's first turn ran comes along under the chat's id. */
  private bring(from: string, to: string): void {
    const left = this.attachedByKey.get(from) ?? [];
    if (from !== to && left.length > 0) {
      this.attachedByKey.delete(from);
      this.attachedByKey.set(to, [...left, ...(this.attachedByKey.get(to) ?? [])]);
    }
  }

  /** What rode the message: a conversation that keeps its parts clears them itself; here they come off the composer. */
  private takeOff(key: string, sent: Sent): void {
    if (sent.own === null) {
      this.attachedByKey.set(key, (this.attachedByKey.get(key) ?? []).filter((one) => !sent.attachments.includes(one)));
    } else {
      sent.own.taken?.(sent.attachments);
    }
  }

  /** Words that cannot go out where they belong go back to that conversation's draft (on screen: the input). */
  private giveBack(from: string, text: string | null): void {
    if (text === null || text.trim() === '') {
      return;
    }
    const key = homeOf(this.host.targets, from);
    if (!this.destroyed && key === this.host.key()) {
      this.host.setText(joined(text, this.host.typed()));
    } else {
      this.host.drafts.set(key, joined(text, this.host.drafts.text(key)));
    }
  }
}
