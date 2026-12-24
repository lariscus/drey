/**
 * D-293: the record that a chat read a *Private* folder, written into its note the moment it happens
 * (`readPrivate: true`), so a turn that failed, was stopped or was cut from the note leaves it. Until the note says it,
 * and for as long as this Drey runs where the note cannot, the chat is held here. The record stands before the model
 * hears what was read ({@link TurnRead}).
 */
import { type ChatNoteStore, PRIVATE_UNRECORDED } from '../../../shared/conversation';

export class PrivateReads {
  private readonly unwritten = new Set<string>();

  constructor(
    private readonly store: Pick<ChatNoteStore, 'markPrivate'>,
    private readonly log: (message: string) => void,
  ) {}

  holds(chatPath: string): boolean {
    return this.unwritten.has(chatPath);
  }

  /** The chat is gone, and what it read with it. */
  forget(chatPath: string): void {
    this.unwritten.delete(chatPath);
  }

  /**
   * The chat, or the folder of chats, has a new path: it is held there too. The old path stays held, for the turn that
   * still runs under it and for a chat of the same path in another vault.
   */
  follow(from: string, to: string): void {
    for (const held of [...this.unwritten].filter((one) => one === from || one.startsWith(`${from}/`))) {
      this.unwritten.add(`${to}${held.slice(from.length)}`);
    }
  }

  /** Whether the note says it now. Never rejects: a note that did not take it leaves the chat held here. */
  async record(chatPath: string): Promise<boolean> {
    this.unwritten.add(chatPath);
    try {
      if (await this.store.markPrivate(chatPath)) {
        this.unwritten.delete(chatPath);
        return true;
      }
      this.log(`chat ${chatPath}: its note cannot carry the Private read`);
    } catch (error) {
      this.log(`chat ${chatPath}: the Private read was not written: ${error instanceof Error ? error.message : String(error)}`);
    }
    return false;
  }
}

/** Whether one turn read a *Private* folder, and its record: written at the first read, tried again at the next one when it failed. */
export class TurnRead {
  private written: Promise<boolean> | null = null;

  constructor(
    private read: boolean,
    private readonly write: () => Promise<boolean>,
  ) {}

  get private(): boolean {
    return this.read;
  }

  /** Resolves once the chat's note says it; rejects when it could not be written, and what was read must not go on. */
  readonly note = async (): Promise<void> => {
    this.read = true;
    this.written = this.written === null ? this.write() : this.written.then((stands) => stands || this.write());
    if (!(await this.written)) {
      throw new Error(PRIVATE_UNRECORDED);
    }
  };

  /** The record under way is through, whatever came of it. */
  async settled(): Promise<void> {
    await this.written;
  }
}
