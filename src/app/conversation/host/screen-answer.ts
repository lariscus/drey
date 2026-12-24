/**
 * The answer on screen as a strip hears it (SDK 1.232, `ConversationScreen.answer`): only the words of what was said
 * since the chat was opened. It tells an answer that is written now from what stood there before, over the change of a
 * message's id when it lands, and counts the answers, so that a plugin needs no knowledge of targets, turns or ids.
 */
import type { ConversationMessage, ScreenAnswer } from '../../../../shared/plugin-api/renderer';
import type { TargetController } from './target-controller';
import { LIVE_MESSAGE_ID } from './target-message';

type AnswerTargets = Pick<TargetController, 'activeId' | 'chat' | 'thread' | 'busy' | 'subscribe'>;

const isWritten = (message: ConversationMessage): boolean => message.id === LIVE_MESSAGE_ID || message.streaming === true;

/** Words an agent says: no line of a run, no failure, no order's card. */
const speaks = (message: ConversationMessage): boolean =>
  message.role === 'agent' && message.text.trim() !== '' && message.line === undefined && message.error === undefined && message.handOver === undefined;

export class ScreenAnswers {
  private no = 0;
  /** The target and the move that led to its chat; another one is another chat on screen. */
  private place = '';
  /** What stood there before the answer, by message id. */
  private old = new Map<string, string>();
  private opened = false;
  private busy = false;
  /** The chat was opened while its turn ran: that answer began unseen and stays old. */
  private begunBefore = false;
  /** A turn began while the chat was on screen, so a message that kept its id may be a new one (*Retry*). */
  private turn = false;
  private left = false;
  private now: ScreenAnswer | null = null;
  private readonly leaving = new Set<() => void>();
  private readonly off: () => void;

  constructor(private readonly targets: AnswerTargets) {
    this.off = targets.subscribe(() => this.follow());
    this.follow();
  }

  /** What was said since the chat came on screen; null = nothing. */
  answer(): ScreenAnswer | null {
    return this.now;
  }

  /** The owner went on (Stop, his next message): the answer so far is behind him. */
  leave(): void {
    this.left = true;
    if (this.now !== null) {
      this.now = { ...this.now, state: 'left' };
    }
    [...this.leaving].forEach((listener) => listener());
  }

  /** `leave` was called: no change of the targets says so while a message only waits. */
  onLeave(listener: () => void): () => void {
    this.leaving.add(listener);
    return () => this.leaving.delete(listener);
  }

  destroy(): void {
    this.off();
  }

  private follow(): void {
    const place = `${this.targets.activeId()}|${this.targets.chat().no}`;
    const busy = this.targets.busy();
    if (place !== this.place) {
      this.place = place;
      this.opened = false;
      this.next();
    }
    const thread = this.targets.thread();
    if (thread === null || thread.unread === true) {
      return;
    }
    if (!this.opened) {
      this.opened = true;
      this.begunBefore = busy;
      this.keepOld(thread.messages);
    } else if (this.begunBefore) {
      this.begunBefore = busy;
      this.keepOld(thread.messages);
    } else if (busy && !this.busy) {
      this.next();
      this.turn = true;
      this.keepOld(thread.messages.filter((message) => !isWritten(message)));
    }
    this.busy = busy;
    this.read(thread.messages);
  }

  private next(): void {
    this.no += 1;
    this.turn = false;
    this.left = false;
    this.now = null;
  }

  private keepOld(messages: readonly ConversationMessage[]): void {
    this.old = new Map(messages.map((message) => [message.id, message.text]));
  }

  private isOld(message: ConversationMessage): boolean {
    const text = this.old.get(message.id);
    return text !== undefined && (!this.turn || text === message.text);
  }

  private read(messages: readonly ConversationMessage[]): void {
    const words = messages.filter((message) => speaks(message) && !this.isOld(message)).map((message) => message.text);
    // A message that lands stands beside its live one for a moment; between the two the words may be gone for a moment.
    const text = words.filter((one, index) => one !== words[index - 1]).join('\n\n');
    const before = this.now?.text ?? '';
    if (text === '' && before === '') {
      return;
    }
    this.now = {
      no: this.no,
      text: this.busy && before.startsWith(text) ? before : text,
      state: this.left ? 'left' : this.busy ? 'writing' : 'done',
    };
  }
}
