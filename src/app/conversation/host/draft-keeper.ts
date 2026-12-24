/**
 * Which drafts go to disk (D-293, owner 2026-12-22): every chat's, except one that has read *Private* content
 * (ADR-0141), whose draft stays in memory. The window asks main per chat and takes a chat as private until it answered:
 * nothing is written then, and what the disk already holds stays there until the answer. A new chat has read nothing,
 * so its draft is written at once; whether a chat without an id is one says {@link KeptDrafts.mayStay}, and
 * of any other nothing is written. While a turn runs its chat is on hold, since the turn may read *Private* content.
 */
import { chatIdOf, holderOf, isNewKey } from './draft-key';
import { dropDraft, storeDraft, type DraftDisk } from './draft-disk';

/** What the keeper reads of the drafts, and what it tells them. */
export interface KeptDrafts {
  keys(): readonly string[];
  text(key: string): string;
  /** `key`, of a chat without an id, is known to be a new chat no turn went out in. */
  mayStay(key: string): boolean;
  /** The chat of `key` no longer exists. */
  gone(key: string): void;
}

export class DraftKeeper {
  private readonly answers = new Map<string, 'open' | 'private' | 'gone'>();
  /** The questions on their way; an answer to an earlier one than this is void. */
  private readonly asks = new Map<string, number>();
  private readonly held = new Set<string>();
  /** The chats a turn went out in before they had an id, and nobody knows what it read. */
  private readonly unclear = new Set<string>();
  private asked = 0;

  constructor(
    private readonly disk: DraftDisk,
    private readonly drafts: KeptDrafts,
  ) {}

  /** The draft of `key` changed. */
  changed(key: string): void {
    const { storage } = this.disk;
    const text = this.drafts.text(key);
    if (text === '') {
      dropDraft(storage, key);
    } else if (this.held.has(key) || this.unclear.has(key)) {
      return;
    } else if (isNewKey(key)) {
      if (this.drafts.mayStay(key)) {
        storeDraft(storage, key, text);
      }
    } else {
      const state = this.answers.get(key);
      if (state === undefined) {
        this.ask(key);
      } else if (state === 'open') {
        storeDraft(storage, key, text);
      } else {
        dropDraft(storage, key);
      }
    }
  }

  /** A turn runs in `key`: nothing is written until {@link release}. */
  hold(key: string): void {
    this.held.add(key);
    this.forget(key);
  }

  /** Nothing of `key` is written in this run. */
  keepInMemory(key: string): void {
    this.unclear.add(key);
  }

  release(key: string): void {
    this.held.delete(key);
    this.recheck(key);
  }

  /** What was known of the chat may no longer hold: asks again when it has a draft. */
  recheck(key: string): void {
    this.forget(key);
    if (this.drafts.text(key) !== '') {
      this.changed(key);
    }
  }

  recheckAll(): void {
    for (const key of new Set([...this.answers.keys(), ...this.asks.keys(), ...this.drafts.keys()])) {
      this.recheck(key);
    }
  }

  private forget(key: string): void {
    this.answers.delete(key);
    this.asks.delete(key);
  }

  private ask(key: string): void {
    if (this.asks.has(key)) {
      return;
    }
    const ask = ++this.asked;
    this.asks.set(key, ask);
    void this.disk
      .privacyOf(holderOf(key), chatIdOf(key))
      .catch(() => 'unknown' as const)
      .then((state) => {
        if (this.asks.get(key) !== ask) {
          return;
        }
        this.asks.delete(key);
        if (state === 'unknown') {
          return; // asked again with the next change of the draft, or when something of the chat changed
        }
        this.answers.set(key, state);
        if (state === 'gone') {
          this.drafts.gone(key);
        }
        this.changed(key);
      });
  }
}
