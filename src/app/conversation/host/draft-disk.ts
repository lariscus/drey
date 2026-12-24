/**
 * D-293: where the composer's drafts are kept between starts, one storage entry per conversation, so one entry that
 * cannot be written (too big, a full storage) never takes the others with it. Which draft may go there is the
 * `DraftKeeper`'s (`draft-keeper.ts`). No DOM.
 */
import type { ConversationPrivacy } from '../../../../shared/conversation';

/** The window's `localStorage`, as far as the drafts use it. */
export type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

/** The storage, and who says whether a chat has read *Private* content. */
export interface DraftDisk {
  readonly storage: DraftStorage;
  /** The state of chat `chatId` of the target `targetId`; a rejection counts as `unknown`. */
  privacyOf(targetId: string, chatId: string): Promise<ConversationPrivacy>;
}

/** The storage key of one conversation's draft: this prefix and the conversation's key. */
export const DRAFT_PREFIX = 'drey.conversation.draft:';

/** The longest draft written to disk; a longer one stays in memory. */
export const DRAFT_MAX_CHARS = 20_000;

/** The storage keys of the drafts the disk holds. */
function draftKeys(storage: DraftStorage): string[] {
  const out: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const name = storage.key(i);
    if (name !== null && name.startsWith(DRAFT_PREFIX)) {
      out.push(name);
    }
  }
  return out;
}

/** The drafts on disk, by conversation key. */
export function readDrafts(storage: DraftStorage): Map<string, string> {
  const out = new Map<string, string>();
  try {
    for (const name of draftKeys(storage)) {
      const text = storage.getItem(name);
      if (text !== null && text !== '') {
        out.set(name.slice(DRAFT_PREFIX.length), text);
      }
    }
  } catch {
    // A storage that cannot be read starts empty.
  }
  return out;
}

/** Takes the draft of `key` off the disk. */
export function dropDraft(storage: DraftStorage, key: string): void {
  try {
    storage.removeItem(DRAFT_PREFIX + key);
  } catch {
    // A storage that refuses changes nothing; the draft still stands in memory for this run.
  }
}

/** Writes the draft of `key`; one too big, or one the storage refuses, leaves the disk. */
export function storeDraft(storage: DraftStorage, key: string, text: string): void {
  if (text.length > DRAFT_MAX_CHARS) {
    dropDraft(storage, key);
    return;
  }
  try {
    storage.setItem(DRAFT_PREFIX + key, text);
  } catch {
    // Never an older text of it on the disk once a newer one could not be written.
    dropDraft(storage, key);
  }
}
