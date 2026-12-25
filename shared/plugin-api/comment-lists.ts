import type { DocumentThread } from '../comment-documents';

/**
 * Comments beside what a plugin draws (SDK 1.236, ADR-0163): the cards of a note's comments for a list the plugin
 * keeps. `api.ui.createCommentList` makes the list, its `page` puts the cards beside the content, and what is drawn
 * there takes part with `comments: { list, part, heading }`: a Markdown view, the report of a planned change, one of
 * its pages.
 */

/** Where a comment points. */
export interface CommentTarget {
  /** The `part` of the document's texts; '' = the whole document. */
  readonly part: string;
  /** The heading it stands under, as the user reads it. */
  readonly heading: string;
  /** The passage as it stands in that part; '' = the whole part. */
  readonly quote: string;
  /** Which one it is, counted from 1, where the same words stand there more than once: keep it with the thread. */
  readonly occurrence?: number;
}

/** A line under a thread, in the plugin's words: whether the passage changed, that nobody answered. */
export interface CommentLine {
  readonly icon?: string;
  readonly text: string;
}

export interface ListedThread extends DocumentThread {
  readonly lines?: readonly CommentLine[];
}

/** What the user has typed and not added yet. */
export interface CommentDrafts {
  /** The comment being written. */
  readonly begun: (CommentTarget & { readonly text: string }) | null;
  /** The answers being written, by thread. */
  readonly replies: Readonly<Record<string, string>>;
}

export interface CommentListSpec {
  /** The threads as the plugin keeps them. A message of the user's without `sent` carries the dot *Not sent yet*. */
  readonly threads: readonly ListedThread[];
  /** Words kept from the last time. */
  readonly drafts?: CommentDrafts;
  /** Keeps a new comment and answers with the id of its thread; `null` or a rejection: not kept, the words stay. */
  readonly onAdd: (target: CommentTarget, text: string) => Promise<string | null>;
  /** Keeps an answer of the user's; `false` or a rejection: not kept, the words stay. */
  readonly onReply: (thread: string, text: string) => Promise<boolean>;
  /** Resolves a thread or opens it again. */
  readonly onResolve: (thread: string, resolved: boolean) => Promise<boolean>;
  /** Deletes a thread; the user has been asked. Without it no card offers *Delete*. */
  readonly onRemove?: (thread: string) => Promise<boolean>;
  /** Whether this thread may be deleted; without it every one may. */
  readonly mayRemove?: (thread: ListedThread) => boolean;
  /** The words begun changed: keep them if they shall outlive the window. */
  readonly onDrafts?: (drafts: CommentDrafts) => void;
}

export interface CommentListHandle {
  /**
   * Puts the content and the cards into one element: the cards beside the text where there is room, else under their
   * passages. One page per list; a second call moves it to other content.
   */
  page(content: HTMLElement): HTMLElement;
  /** The threads as they are now. An open card and the words in it stay. */
  update(threads: readonly ListedThread[]): void;
  /** Opens the field for a comment on a part, or without one on the whole document. */
  start(at?: Pick<CommentTarget, 'part' | 'heading'>): void;
  showResolved(on: boolean): void;
  /** Makes a thread the active one and brings its passage on screen. */
  reveal(thread: string): void;
  dispose(): void;
}

/** Ties what is drawn to a list: this is `part` of the document. */
export interface CommentsHere {
  readonly list: CommentListHandle;
  readonly part: string;
  readonly heading: string;
}
