/**
 * The composer's drafts, one per conversation (req-585):
 * a chat keeps what was typed into it, and a message goes to the chat it was
 * typed in. Keyed by `conversationKeyOf`; the draft of a chat without an id moves
 * to the chat's own key once that is known (`DraftWatch`). Kept on disk when a
 * {@link DraftDisk} is given (D-293), as far as the `DraftKeeper` lets it: words queued behind a turn
 * of a chat whose conversation went away meanwhile (the Assistant switched off)
 * wait in that chat's draft until it is back, also after a restart. No DOM.
 */
import { DRAFT_MAX_CHARS, readDrafts, type DraftDisk } from './draft-disk';
import { DraftKeeper } from './draft-keeper';
import { holderOf, isNewKey, openingOf, workOf } from './draft-key';
import { TypedWords } from './typed-words';

export { conversationKeyOf, landedKey } from './draft-key';

const joined = (...parts: readonly string[]): string => parts.filter((part) => part.trim() !== '').join('\n\n');

export class DraftStore {
  /** What he typed of the words these drafts hold, or a field held. */
  readonly words = new TypedWords();
  private readonly texts: Map<string, string>;
  private readonly listeners = new Set<() => void>();
  /** The drafts as the disk held them, not changed in this run. */
  private readonly fromDisk: Set<string>;
  private readonly keeper: DraftKeeper | null;
  private mayStay: (key: string) => boolean = () => false;
  /** The new chats of earlier runs that were never sent, by key; the next new chat of their target and work takes them. */
  private readonly unsent: Set<string>;
  /** The new chats that looked for some: each does once, when it is first on screen. */
  private readonly took = new Set<string>();

  constructor(disk: DraftDisk | null = null) {
    this.texts = disk === null ? new Map() : readDrafts(disk.storage);
    this.fromDisk = new Set(this.texts.keys());
    this.unsent = new Set([...this.texts.keys()].filter(isNewKey));
    this.keeper = disk === null ? null : new DraftKeeper(disk, { keys: () => [...this.texts.keys()], text: (key) => this.text(key), mayStay: (key) => this.mayStay(key), gone: (key) => this.gone(key) });
    this.keeper?.recheckAll();
  }

  text(key: string): string {
    return this.texts.get(key) ?? '';
  }

  set(key: string, text: string): void {
    if (this.text(key) === text) {
      return;
    }
    if (text === '') {
      this.texts.delete(key);
    } else {
      this.texts.set(key, text);
    }
    this.fromDisk.delete(key);
    this.keeper?.changed(key);
    this.emit();
  }

  /** A turn runs in the chat of `key`, which may read *Private* content: its draft is not written until it is over. */
  hold(key: string): void {
    this.keeper?.hold(key);
  }

  release(key: string): void {
    this.keeper?.release(key);
  }

  /** What a turn read in the chat of `key` cannot be told: nothing of it is written in this run. */
  keepInMemory(key: string): void {
    this.keeper?.keepInMemory(key);
  }

  /** The chat of `key` may have changed: whether its draft may stand on disk is asked again. */
  recheck(key: string): void {
    this.keeper?.recheck(key);
  }

  recheckAll(): void {
    this.keeper?.recheckAll();
  }

  /** `mayStay` says of a key without a chat id whether that is a new chat no turn went out in; until it is given, none is. */
  unlessSent(mayStay: (key: string) => boolean): void {
    this.mayStay = mayStay;
  }

  /** The drafts of this run whose chat has no id yet. */
  newKeys(): readonly string[] {
    return [...this.texts.keys()].filter((key) => isNewKey(key) && !this.unsent.has(key));
  }

  /** The words of `from` belong to the chat `to`: they go behind what waits there. */
  move(from: string, to: string): void {
    const words = this.text(from);
    if (words === '' || from === to) {
      return;
    }
    this.texts.delete(from);
    this.texts.set(to, joined(this.text(to), words));
    this.fromDisk.delete(from);
    this.fromDisk.delete(to);
    this.keeper?.changed(from);
    this.keeper?.recheck(to); // what was known of that chat may be old
    this.emit();
  }

  /**
   * The new chat `key` is on screen: it takes the words of the new chats of its target and work that an earlier run left
   * unsent, oldest first, as many as one stored draft holds; what does not fit waits for the next new chat.
   */
  takeUnsent(key: string): void {
    this.unsent.delete(key); // left unsent itself, and on screen again
    if (this.took.has(key)) {
      return;
    }
    this.took.add(key);
    const left = [...this.unsent].filter((one) => holderOf(one) === holderOf(key) && workOf(one) === workOf(key)).sort((a, b) => openingOf(a) - openingOf(b));
    for (const one of left) {
      if (joined(this.text(key), this.text(one)).length > DRAFT_MAX_CHARS) {
        return;
      }
      this.unsent.delete(one);
      this.move(one, key);
    }
  }

  /** Fires when a draft changed; returns the unsubscribe. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** A deleted chat's draft goes; words typed in this run stay in memory, off the disk, while its composer may stand. */
  private gone(key: string): void {
    if (this.fromDisk.delete(key)) {
      this.texts.delete(key);
      this.emit();
    }
  }

  private emit(): void {
    for (const listener of [...this.listeners]) {
      listener();
    }
  }
}
