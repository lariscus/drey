import { Injectable, computed, signal } from '@angular/core';
import type { CommentAnswer, CommentReviser, CommentReviseRequest } from '../../../shared/plugin-api/renderer';

interface Registered {
  readonly owner: string;
  readonly revise: CommentReviser;
}

/**
 * Who answers a reply of the owner in a comment thread (SDK 1.120, req-699; SDK 1.78's *Revise* seam,
 * ADR-0113): a plugin registers a reviser (the Assistant does); the base hands it the note and the thread
 * at once. The first registration answers; none = a reply is only written.
 */
@Injectable({ providedIn: 'root' })
export class CommentRevisers {
  private readonly entries = signal<readonly Registered[]>([]);

  /** Whether anyone answers a reply. */
  readonly available = computed(() => this.entries().length > 0);

  register(owner: string, revise: CommentReviser): () => void {
    const entry: Registered = { owner, revise };
    this.entries.update((list) => [...list, entry]);
    return () => this.entries.update((list) => list.filter((e) => e !== entry));
  }

  /** Hands the request to the first reviser; `null` when there is none or it does not take the request. */
  revise(request: CommentReviseRequest): CommentAnswer | null {
    return this.entries()[0]?.revise(request) ?? null;
  }
}
