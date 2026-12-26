import { Injectable, signal } from '@angular/core';

/** What the owner's own comments are signed with (`reviewAuthor`). */
@Injectable({ providedIn: 'root' })
export class CommentAuthorService {
  private readonly told = signal<string | null>(null);
  /** Null until main has said it; empty: main does not know it. */
  readonly name = this.told.asReadonly();
  /** Settles once {@link name} is known. */
  readonly ready: Promise<void> = Promise.resolve()
    .then(() => window.dreyApi.reviewAuthor())
    .catch(() => '')
    .then((name) => this.told.set(name));
}
