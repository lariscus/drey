import { computed, signal } from '@angular/core';
import type { CommentDrafts, CommentListSpec, CommentTarget, ListedThread } from '../../../../shared/plugin-api/renderer';
import type { MrsfComment } from '../../../../shared/review';
import type { CardComments, CardNote, CardThreads } from '../card-comments';
import type { CommentDraft } from '../comments.service';
import { DRAFT } from '../review-card';
import type { PlacedThread } from '../review-threads';

/** The key under which the cards know the one document of a list. */
export const LIST_KEY = 'document';

/** What has a card: a thread, or the comment being written ({@link DRAFT}). */
export interface Listed extends CommentTarget {
  readonly id: string;
  readonly settled: boolean;
}

/**
 * The comments of a document a plugin keeps, as the cards show them (ADR-0163). The threads are the plugin's; what is
 * open, what is being typed and where he is stay here, so they outlive whatever is drawn anew.
 */
export class DocumentCommentList implements CardComments {
  readonly onDocument = true;
  readonly currentKey = signal(LIST_KEY).asReadonly();
  readonly activeId = signal<string | null>(null);
  readonly showResolved = signal(false);
  /** Beside the page every card is read in full. */
  readonly expandAll = signal(true).asReadonly();
  readonly hovered = signal<{ readonly key: string; readonly id: string } | null>(null);
  readonly replyFocus = signal(0);
  readonly replyFor = signal<string | null>(null);
  readonly menuFor = signal<string | null>(null);
  private readonly target = signal<CommentTarget | null>(null);
  readonly draft = computed<CommentDraft | null>(() => {
    const at = this.target();
    return at === null ? null : { key: LIST_KEY, from: 0, to: 0, text: at.quote };
  });
  private readonly threads = signal<readonly ListedThread[]>([]);
  /** The threads whose passage is nowhere on the page. */
  private readonly lost = signal<ReadonlySet<string>>(new Set());
  private readonly words = new Map<string, string>();
  /** Counts up when the words of an open field were changed here, for the card to draw them. */
  private readonly rewritten = signal(0);
  private readonly underway = new Set<string>();
  /** Brings the passage of a thread on screen; the page puts it in. */
  bring: (id: string) => void = () => undefined;

  /** `failed`: something was not kept, and the user is told. */
  constructor(
    private readonly spec: CommentListSpec,
    private readonly failed: () => void,
  ) {
    this.threads.set(spec.threads);
    const { begun = null, replies = {} } = spec.drafts ?? {};
    Object.entries(replies).forEach(([id, text]) => this.words.set(id, text));
    if (begun !== null) {
      this.words.set(DRAFT, begun.text);
      const { text: _text, ...target } = begun;
      this.target.set(target);
    }
  }

  /** Everything that has a card now. */
  readonly listed = computed<readonly Listed[]>(() => {
    const at = this.target();
    const threads = this.threads()
      .filter((one) => !one.resolved || this.showResolved())
      .map(({ id, part, heading, quote, occurrence, resolved }): Listed => ({ id, part, heading, quote, ...(occurrence === undefined ? {} : { occurrence }), settled: resolved }));
    return at === null ? threads : [...threads, { ...at, id: DRAFT, settled: false }];
  });

  /** What the page marks strongly: the passage being commented, else the card under the pointer, else the active one. */
  readonly marked = computed(() => (this.target() !== null ? DRAFT : (this.hovered()?.id ?? this.activeId())));

  private readonly placed = computed<readonly PlacedThread[]>(() => this.threads().map((thread) => placedOf(thread, this.lost().has(thread.id))));

  update(threads: readonly ListedThread[]): void {
    this.threads.set(threads);
  }

  setLost(ids: ReadonlySet<string>): void {
    const now = this.lost();
    if (ids.size !== now.size || [...ids].some((id) => !now.has(id))) {
      this.lost.set(ids);
    }
  }

  /** Opens the field at a passage. Words begun elsewhere come along. */
  begin(target: CommentTarget): void {
    this.replyFor.set(null);
    this.activeId.set(null);
    this.target.set(target);
    this.told();
  }

  revision(): number {
    this.placed();
    this.rewritten();
    return 0;
  }

  loadedFor(key: string): CardThreads | null {
    return key !== LIST_KEY ? null : { writable: true, threads: () => [...this.placed()], marks: () => [], settledMarks: () => [], sectionOfPlace: () => '' };
  }

  hover(_key: string | null, id: string | null): void {
    this.hovered.set(id === null ? null : { key: LIST_KEY, id });
  }

  activate(id: string | null): void {
    if (id !== DRAFT) {
      this.activeId.set(id);
    }
  }

  requestReply(id: string): void {
    this.activeId.set(id);
    this.replyFor.set(id);
    this.replyFocus.update((n) => n + 1);
  }

  async reply(id: string, text: string): Promise<void> {
    const words = this.typed(id);
    const kept = await this.keep(id, () => this.spec.onReply(id, text));
    if (!kept) {
      return;
    }
    const rest = unsentOf(this.typed(id), words);
    this.type(id, rest);
    if (rest === '') {
      this.replyFor.update((open) => (open === id ? null : open));
    } else {
      this.rewritten.update((n) => n + 1);
    }
  }

  async setResolved(id: string, resolved: boolean): Promise<void> {
    await this.keep(id, () => this.spec.onResolve(id, resolved));
  }

  /** The plugin deletes a thread as a whole; an answer alone is nothing it is asked about. */
  async remove(id: string): Promise<void> {
    const { onRemove } = this.spec;
    if (onRemove !== undefined && this.threads().some((one) => one.id === id)) {
      await this.keep(id, () => onRemove(id));
    }
  }

  revealPlace(id: string): void {
    this.activate(id);
    this.bring(id);
  }

  async submitDraft(text: string): Promise<void> {
    const target = this.target();
    if (target === null || text.trim() === '') {
      return;
    }
    const words = this.typed(DRAFT);
    let thread: string | null = null;
    const kept = await this.keep(DRAFT, async () => (thread = await this.spec.onAdd(target, text.trim())) !== null);
    if (!kept) {
      return;
    }
    const rest = unsentOf(this.typed(DRAFT), words);
    if (rest === '' && this.target() === target) {
      this.dropDraft();
      this.activeId.set(thread);
    } else {
      // He went on typing, or began at another passage: the field stays, and is drawn with what is left.
      this.target.update((at) => (at === null ? null : { ...at }));
      this.type(DRAFT, rest);
    }
  }

  dropDraft(): void {
    this.words.delete(DRAFT);
    this.target.set(null);
    this.told();
  }

  isUnsent(id: string): boolean {
    const threads = this.threads();
    const message = threads.find((one) => one.id === id)?.messages[0] ?? threads.flatMap(({ messages }) => messages).find((one) => one.id === id);
    return message?.by === 'owner' && message.sent !== true;
  }

  isAnswering(): boolean {
    return false;
  }

  isUnanswered(): boolean {
    return false;
  }

  /** Whether the card of `id` has a field open. */
  isTyping(id: string): boolean {
    return id === DRAFT ? this.target() !== null : this.replyFor() === id;
  }

  typed(id: string): string {
    return this.words.get(id) ?? '';
  }

  type(id: string, words: string): void {
    if (words === '') {
      this.words.delete(id);
    } else {
      this.words.set(id, words);
    }
    this.told();
  }

  notesOf(id: string): readonly CardNote[] {
    return this.threads().find((one) => one.id === id)?.lines ?? [];
  }

  mayRemove(id: string): boolean {
    const thread = this.threads().find((one) => one.id === id);
    const { onRemove, mayRemove } = this.spec;
    return onRemove !== undefined && thread !== undefined && (mayRemove === undefined || safely(() => mayRemove(thread)) === true);
  }

  private told(): void {
    const at = this.target();
    const replies = Object.fromEntries([...this.words].filter(([id]) => id !== DRAFT));
    const drafts: CommentDrafts = { begun: at === null ? null : { ...at, text: this.typed(DRAFT) }, replies };
    safely(() => this.spec.onDrafts?.(drafts));
  }

  /** Asks the plugin once at a time for each card; what it does not keep is said, and nothing typed is lost. */
  private async keep(id: string, ask: () => Promise<boolean>): Promise<boolean> {
    if (this.underway.has(id)) {
      return false;
    }
    this.underway.add(id);
    let kept = false;
    try {
      // Awaited inside: a plugin may throw before it returns a promise.
      kept = await ask();
    } catch (error) {
      console.warn('comment list: a callback of the plugin failed', error);
    } finally {
      this.underway.delete(id);
    }
    if (!kept) {
      this.failed();
    }
    return kept;
  }
}

/** What of the field is not kept yet: he typed on after `kept`. Words changed in themselves stay whole. */
function unsentOf(now: string, kept: string): string {
  return now.startsWith(kept) ? now.slice(kept.length).trimStart() : now;
}

/** A callback that is only told or asked something must not stop the card. */
function safely<T>(call: () => T): T | undefined {
  try {
    return call();
  } catch (error) {
    console.warn('comment list: a callback of the plugin failed', error);
    return undefined;
  }
}

function placedOf(thread: ListedThread, isLost: boolean): PlacedThread {
  const place = { status: isLost ? ('detached' as const) : thread.quote === '' ? ('document' as const) : ('exact' as const) };
  const comment = (id: string, message: ListedThread['messages'][number] | undefined): MrsfComment => ({
    id,
    author: message?.author ?? '',
    timestamp: message?.at ?? '',
    text: message?.text ?? '',
    resolved: thread.resolved,
  });
  const [first, ...answers] = thread.messages;
  return { root: comment(thread.id, first), replies: answers.map((one) => comment(one.id, one)), orphanedReply: false, place, places: [place], quote: thread.quote };
}
