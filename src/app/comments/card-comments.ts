import { inject, InjectionToken, type Signal, type WritableSignal } from '@angular/core';
import { CommentsService, type CommentDraft } from './comments.service';
import type { ReviewDoc } from './review-doc';

/** One list of comments as the cards read it: a note's ({@link ReviewDoc}) or a plugin's (`DocumentReview`). */
export type CardThreads = Pick<ReviewDoc, 'threads' | 'marks' | 'settledMarks' | 'sectionOfPlace' | 'writable'>;

/** A line a plugin puts under a thread, such as whether its passage changed. */
export interface CardNote {
  readonly icon?: string;
  readonly text: string;
}

/**
 * What the cards and the lane need of the comments they show (ADR-0163). The notes' service is one, a list a plugin
 * keeps (`DocumentComments`) the other; the cards are the same for both. What only a list can do is optional.
 */
export interface CardComments {
  readonly currentKey: Signal<string | null>;
  readonly activeId: Signal<string | null>;
  readonly draft: Signal<CommentDraft | null>;
  readonly showResolved: Signal<boolean>;
  readonly expandAll: Signal<boolean>;
  readonly hovered: Signal<{ readonly key: string; readonly id: string } | null>;
  readonly replyFocus: Signal<number>;
  readonly replyFor: WritableSignal<string | null>;
  readonly menuFor: WritableSignal<string | null>;
  /** Changes with every change of the threads: a computed that reads them depends on it. */
  revision(): number;
  loadedFor(key: string): CardThreads | null;
  hover(key: string | null, id: string | null): void;
  activate(id: string | null): void;
  requestReply(id: string, key?: string | null): void;
  reply(id: string, text: string, key?: string | null): Promise<void>;
  setResolved(id: string, resolved: boolean, key?: string | null): Promise<void>;
  remove(id: string, key?: string | null): Promise<void>;
  revealPlace(id: string, index: number): void;
  submitDraft(text: string): Promise<void>;
  dropDraft(): void;
  isUnsent(id: string, key?: string | null): boolean;
  isAnswering(id: string, key?: string | null): boolean;
  isUnanswered(id: string, key?: string | null): boolean;
  /** The threads are on a document that is no note: what a card says of them names it so. */
  readonly onDocument?: boolean;
  /** The words begun in the field of a thread or of the composer: they outlive the card, which may be drawn anew. */
  typed?(id: string): string;
  type?(id: string, words: string): void;
  /** Lines under the thread. */
  notesOf?(id: string): readonly CardNote[];
  /** Whether the user may delete the thread; absent: yes. */
  mayRemove?(id: string): boolean;
}

/** The comments the cards below an injector show; without a provider of its own, those of the notes. */
export const CARD_COMMENTS = new InjectionToken<CardComments>('the comments the cards show', { providedIn: 'root', factory: () => inject(CommentsService) });
