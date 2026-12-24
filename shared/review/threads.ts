/**
 * Comments as threads (MRSF §6.2 `reply_to`): a root comment and its
 * replies in file order. A reply to a reply joins its root's thread (the
 * panel draws one flat conversation per card); a reply whose parent is not
 * in the file becomes a root of its own (MRSF §10: kept, flagged).
 */
import { sameAuthor } from './companion-author';
import { MrsfComment } from './mrsf-types';

export interface ReviewThread {
  readonly root: MrsfComment;
  /** The replies, in file order. */
  readonly replies: readonly MrsfComment[];
  /** The root names a parent the file does not contain. */
  readonly orphanedReply: boolean;
}

/** The threads of a sidecar's comments, roots in file order. */
export function buildThreads(comments: readonly MrsfComment[]): ReviewThread[] {
  const byId = new Map(comments.map((c) => [c.id, c]));
  const rootOf = (comment: MrsfComment): MrsfComment => {
    const seen = new Set<string>();
    let current = comment;
    while (current.reply_to !== undefined && !seen.has(current.id)) {
      seen.add(current.id);
      const parent = byId.get(current.reply_to);
      if (parent === undefined) {
        return current;
      }
      current = parent;
    }
    return current;
  };
  const replies = new Map<string, MrsfComment[]>();
  const roots: MrsfComment[] = [];
  for (const comment of comments) {
    const root = rootOf(comment);
    if (root === comment) {
      roots.push(comment);
    } else {
      replies.set(root.id, [...(replies.get(root.id) ?? []), comment]);
    }
  }
  return roots.map((root) => ({
    root,
    replies: replies.get(root.id) ?? [],
    orphanedReply: root.reply_to !== undefined,
  }));
}

/** A thread is open while its root is (MRSF §9: each comment resolves on its own; the card follows the root). */
export function isOpen(thread: ReviewThread): boolean {
  return !thread.root.resolved;
}

/** The author of the last message of a thread: its last reply in file order, else the root. */
export function lastAuthorOf(thread: ReviewThread): string {
  return (thread.replies.at(-1) ?? thread.root).author;
}

/**
 * req-663: how many open threads wait on `author` — the last message is someone else's (the owner
 * replied, or opened the thread). A thread `author` wrote last waits on the owner and is not counted.
 */
export function countThreadsAwaiting(comments: readonly MrsfComment[], author: string): number {
  return buildThreads(comments).filter((t) => isOpen(t) && !sameAuthor(lastAuthorOf(t), author)).length;
}
