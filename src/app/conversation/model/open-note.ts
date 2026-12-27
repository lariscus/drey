import type { ChatAnnotations, ChatNoteView } from '../../../../shared/conversation';

export interface OpenNotePorts {
  read(chat: string): Promise<ChatNoteView>;
  annotations(chat: string): Promise<ChatAnnotations | null>;
  changed(): void;
}

/**
 * The chat note on screen: what was read of it last, and whether that is still what the note says. The turns of the
 * chat being left stay drawn while the next one is read; `stands` tells whether anything may act on them.
 */
export class OpenNote {
  private note: ChatNoteView | null = null;
  /** The chat `note` was read of, also when it no longer stands. */
  private from: string | null = null;
  /** The chat `note` is the current state of; null = none, or it was written since. */
  private of: string | null = null;
  /** Counts the reads, so an older one never lands over a newer. */
  private reads = 0;
  /** Counts the writes heard of: a read begun before one may hold the note from before it. */
  private writes = 0;

  constructor(private readonly ports: OpenNotePorts) {}

  view(): ChatNoteView | null {
    return this.note;
  }

  /** Whose note `view` is: while the next chat is read, the one being left. */
  chat(): string | null {
    return this.from;
  }

  stands(chat: string | null): boolean {
    return this.of === chat;
  }

  /**
   * The note was written elsewhere: its turns may stand at other places until it is read again. A read under way is
   * drawn when it lands (what the owner waits for), but does not stand either.
   */
  outdated(): void {
    this.writes += 1;
    this.of = null;
  }

  /** Nothing is open any more; a read under way is dropped. */
  clear(): void {
    this.reads += 1;
    this.note = null;
    this.from = null;
    this.of = null;
  }

  /** Reads the note of `chat`; one overtaken by a later read is dropped, its failure too. */
  async load(chat: string): Promise<void> {
    const turn = ++this.reads;
    const before = this.writes;
    let read: ChatNoteView;
    try {
      read = await this.ports.read(chat);
    } catch (error) {
      if (turn === this.reads) {
        throw error;
      }
      return;
    }
    if (turn !== this.reads) {
      return;
    }
    // What was kept apart from the note stands until it is read anew, or what is drawn from it would blink.
    const known = this.from === chat ? this.note?.manifests : undefined;
    const shown = known === undefined ? read : { ...read, manifests: known };
    this.note = shown;
    this.from = chat;
    this.of = before === this.writes ? chat : null;
    // req-945: drawn at once; what the responder keeps apart from the note joins when it comes.
    void this.ports.annotations(chat).then(
      (added) => {
        if (added?.manifests !== undefined && this.note === shown) {
          this.note = { ...read, manifests: added.manifests };
          this.ports.changed();
        }
      },
      () => undefined,
    );
  }

  /** Reads `chat` anew without a word when it fails: what is drawn stays, and nothing acts on it. */
  reread(chat: string): void {
    void this.load(chat).then(
      () => this.ports.changed(),
      () => undefined,
    );
  }
}
