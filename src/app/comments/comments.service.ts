import { Injectable, type OnDestroy, computed, effect, inject, signal, untracked } from '@angular/core';
import type { ChangeDesc } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { EditorView as CmEditorView } from '@codemirror/view';
import { reviewMarksField, type ReviewMarkup, setActiveReviewMark, setHoveredReviewMark, setReviewMarkup, setReviewMarks } from '@markdown-surface/review-marks';
// The sidecar path rule only: the MRSF model (and the yaml library under it) loads lazily, in its own chunk.
import { canCarryReview, reviewSidecarPathFor } from '../../../shared/review';
import { isSuggestion, placesOf } from '../../../shared/review';
import { lineAt, lineStarts } from '../../../shared/review';
import type { CommentAnswer, CommentReviseRequest, CommentThreadInfo } from '../../../shared/plugin-api/renderer';
import { EditorService } from '../services/editor.service';
import { EditorPrefsService } from '../editor/editor-prefs.service';
import { CommentRevisers } from './comment-revisers.service';
import { LogService } from '../services/log.service';
import { docKey, pathOfKey } from '../services/open-doc';
import { readClosedNote, type ClosedNote } from './closed-note';
import { CommentOutbox } from './comment-outbox.service';
import type { ReviewDoc } from './review-doc';
import { unsentIds } from './unsent';
import { missedDecisions, type MissedOp } from '../../../shared/review';
import type { AppliedOps } from '../../../shared/review';
import type { CommentsLeftKind } from '../../../shared/review';
import type { ReopenBlock } from '../../../shared/review';
import { ToastService } from '../states';
import { I18nService } from '../i18n';

/** req-699: a thread of a note, as the answer marks name it. */
const answerKey = (key: string, rootId: string): string => `${key} > ${rootId}`;

/** The mark id of the passage a new comment is being written on. */
const DRAFT_MARK = 'draft';

/** What the owner reads when comments are not where their file is. */
const COMMENTS_LEFT_KEYS = {
  stayed: 'comments.left_behind',
  copy_left: 'comments.left.copy',
  not_copied: 'comments.left.not_copied',
  not_set_aside: 'comments.left.not_set_aside',
  not_removed: 'comments.left.not_removed',
} as const satisfies Record<CommentsLeftKind, string>;

/** How long the text stays still before the changes that cannot be placed are looked for again. */
const RECHECK_IDLE_MS = 300;

/** One send that came back: what it carried, the threads' messages when it left, and whether he stopped it. */
interface SentTurn {
  readonly unsent: readonly { readonly threadId: string; readonly ids: readonly string[] }[];
  readonly before: ReadonlyMap<string, ReadonlySet<string>>;
  readonly rejected: readonly string[];
  readonly stopped: boolean;
}

/** The selection a new comment is being written on (board *Comment states* 2). */
export interface CommentDraft {
  readonly key: string;
  readonly from: number;
  readonly to: number;
  readonly text: string;
}

/**
 * Comments on the open notes (ADR-0113, req-402): loads a note's MRSF
 * sidecar when its tab becomes active, keeps the highlights of every view
 * showing it in step, writes the sidecar on each change (atomically, apart
 * from the note's own save) and brings its line fields up to date when the
 * note is saved. The Comments panel and the editor extension both talk to
 * this one service.
 */
@Injectable({ providedIn: 'root' })
export class CommentsService implements OnDestroy {
  private readonly editor = inject(EditorService);
  private readonly log = inject(LogService);
  private readonly revisers = inject(CommentRevisers);
  private readonly toasts = inject(ToastService);
  private readonly i18n = inject(I18nService);
  private readonly docs = new Map<string, ReviewDoc>();
  /** What was changed here and is not in the comments files yet; it outlives the note's tab. */
  private readonly outbox = inject(CommentOutbox);
  /** The pending look for waiting changes, per note ({@link recheckSoon}). */
  private readonly rechecks = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly prefs = inject(EditorPrefsService);
  /** Every surface showing a note, with how to read which note it shows now (the tab can change under it). */
  private readonly views = new Map<EditorView, () => string | null>();
  private readonly savedSeen = new Map<string, string>();
  /** req-831: the mode each open document showed at the last look — a flip re-marks its views. */
  private readonly modesSeen = new Map<string, string>();
  private readonly version = signal(0);
  private author: Promise<string> | null = null;
  private draftView: EditorView | null = null;

  /** The comment whose card is active and whose passage is drawn strong. */
  readonly activeId = signal<string | null>(null);
  readonly draft = signal<CommentDraft | null>(null);
  readonly showResolved = signal(false);
  /** The lane's *Expand all cards*: every thread stands as a full card, as before the rows (like {@link showResolved}, kept for the session). */
  readonly expandAll = signal(false);
  /** Bumped when the per-change toolbar's *Reply* asks the panel to focus the active card's reply field. */
  readonly replyFocus = signal(0);

  /**
   * req-831: the card the pointer rests on, by note and thread — its places are marked in the text until the pointer
   * leaves. Nothing follows the caret (req-426); a click makes a card {@link activeId} instead.
   */
  readonly hovered = signal<{ readonly key: string; readonly id: string } | null>(null);
  /** req-831: the thread whose reply field stands open in its card in the lane. */
  readonly replyFor = signal<string | null>(null);
  /** The thread whose card has its ⋯ menu open: the card stays open in the lane while it is (a card does not fold under a menu). */
  readonly menuFor = signal<string | null>(null);

  /** The active tab's key when it is a note that can carry comments. */
  readonly currentKey = computed<string | null>(() => {
    const key = this.editor.activePath();
    const doc = key === null ? null : this.editor.docFor(key);
    if (doc === null || doc.vaultId === null || doc.kind !== 'text' || !doc.existsOnDisk) {
      return null;
    }
    return canCarryReview(doc.path) ? doc.key : null;
  });

  /**
   * The active note's comments, or `null` while none can be shown. The
   * model changes in place, so every version bump counts as a change.
   */
  readonly current = computed<ReviewDoc | null>(
    () => {
      this.version();
      const key = this.currentKey();
      return key === null ? null : (this.docs.get(key) ?? null);
    },
    { equal: () => false },
  );

  /**
   * req-849: the send under way, by note — one at a time per note; the bar's button is its Stop. The threads it
   * carries are in {@link answering}, keyed by the note's tab key, then the thread's root id: their cards say so.
   */
  private readonly sends = new Map<string, { readonly answer: CommentAnswer; stopped: boolean }>();
  private readonly sending = signal<ReadonlySet<string>>(new Set());
  /** The messages a running send carries, by id: not waiting any more, and marked in the file only once they were answered. */
  private readonly carrying = signal<ReadonlySet<string>>(new Set());
  readonly answering = signal<ReadonlySet<string>>(new Set());
  /** req-699, req-849: the threads a send got no answer in (the model failed); cleared by the next send or reply. */
  readonly unanswered = signal<ReadonlySet<string>>(new Set());
  /** req-849: who the owner is in the comments files (`reviewAuthor`) — his messages are the ones a send carries. */
  private readonly owner = signal('');

  constructor() {
    this.outbox.onWritten((key, applied) => this.onWritten(key, applied));
    // A spec without the bridge has no owner: nothing counts as his.
    void Promise.resolve()
      .then(() => this.ownerName())
      .then((name) => this.owner.set(name))
      .catch(() => undefined);
    effect(() => {
      const key = this.currentKey();
      if (key !== null) {
        // The surface's path input may settle a moment after its text: push once that is done.
        untracked(() => void this.ensureLoaded(key).then(() => setTimeout(() => this.pushAll(key))));
      }
    });
    effect(() => {
      void this.draft();
      untracked(() => {
        const key = this.currentKey();
        if (key !== null) {
          this.pushAll(key);
        }
      });
    });
    // req-831: the card under the pointer, the settled threads shown and the markup re-mark every view; nothing else moves.
    effect(() => {
      void this.hovered();
      void this.showResolved();
      void this.prefs.reviewMarkup();
      untracked(() => this.pushEverywhere());
    });
    effect(() => {
      const docs = this.editor.openDocs();
      // req-831: a document that changed its mode shows its changes in another markup (Source is plain source).
      const flipped = docs.filter((doc) => this.modesSeen.get(doc.key) !== doc.viewMode);
      for (const doc of flipped) {
        this.modesSeen.set(doc.key, doc.viewMode);
      }
      untracked(() => {
        for (const doc of flipped) {
          this.pushAll(doc.key);
        }
        this.onDocsChanged(docs);
      });
    });
    // A spec without the bridge, or an older preload, simply has no pushes.
    window.dreyApi?.onReviewChanged?.((event) => void this.reload(docKey(event.vaultId, event.notePath)));
    window.dreyApi?.onCommentsLeft?.((left) =>
      this.toasts.show({ text: this.i18n.t(COMMENTS_LEFT_KEYS[left.kind], { path: left.path, file: left.commentFile }), kind: 'error' }),
    );
    window.dreyApi?.onVaultChanged?.((push) => {
      for (const key of this.docs.keys()) {
        const doc = this.editor.docFor(key);
        const touched =
          push.paths === undefined || push.paths.includes(reviewSidecarPathFor(doc?.path ?? ''));
        if (doc !== null && (push.vaultId === undefined || push.vaultId === doc.vaultId) && touched) {
          void this.reload(key);
        }
      }
    });
  }

  /** Whether the tab at `vaultId`/`path` is a saved Markdown note in a vault — one that can carry comments. */
  canComment(vaultId: string | null, path: string | null): boolean {
    if (path === null || vaultId === null || !canCarryReview(path)) {
      return false;
    }
    const doc = this.editor.docFor(docKey(vaultId, path));
    return doc !== null && doc.vaultId !== null && doc.kind === 'text' && doc.existsOnDisk;
  }

  /** The tab key of `vaultId`/`path`, or `null` when no note is named. */
  keyFor(vaultId: string | null, path: string | null): string | null {
    return path === null ? null : docKey(vaultId, path);
  }

  /** A surface came up (or a fresh document was loaded into it); `keyOf` names the note it shows. Returns its detach. */
  attach(view: EditorView, keyOf: () => string | null): () => void {
    this.views.set(view, keyOf);
    setTimeout(() => {
      if (this.views.has(view)) {
        this.pushTo(view);
      }
    });
    return () => {
      const key = this.keyOf(view);
      this.views.delete(view);
      if (key !== undefined && this.viewOf(key) === undefined) {
        this.cancelRecheck(key);
      }
    };
  }

  /** The view shows no note but a plugin's document, whose own list marks it (ADR-0163). */
  leave(view: EditorView): void {
    this.views.delete(view);
  }

  private keyOf(view: EditorView): string | undefined {
    return this.views.get(view)?.() ?? undefined;
  }

  /** The editor moved the marks of the note it shows. */
  onMapped(view: EditorView, changes?: ChangeDesc): void {
    const key = this.keyOf(view);
    const review = key === undefined ? undefined : this.docs.get(key);
    if (key === undefined || review === undefined) {
      return;
    }
    const marks = view.state.field(reviewMarksField, false)?.marks ?? [];
    // D-280: a change that cannot be placed is looked for again once typing pauses.
    if (review.hasWaiting) {
      // Where a waiting change was last held follows the edit, so an undo brings it back to where it stood.
      if (changes !== undefined) {
        review.mapWaiting((pos, assoc) => changes.mapPos(pos, assoc));
      }
      this.recheckSoon(key);
    }
    if (review.applyMapped(marks)) {
      const text = view.state.doc.toString();
      // Not inside the view's own update: a dispatch there is refused.
      queueMicrotask(() => {
        review.reanchorAll(text);
        this.pushAll(key);
        this.bump();
      });
      return;
    }
    this.bump();
  }

  /**
   * Looks for the note's waiting changes again once the text has been still for {@link RECHECK_IDLE_MS} — one text
   * and one line table per pause, not per keystroke (an undo, a paste, a restored line bring a change back).
   */
  private recheckSoon(key: string): void {
    clearTimeout(this.rechecks.get(key));
    this.rechecks.set(
      key,
      setTimeout(() => {
        this.rechecks.delete(key);
        // Read by key when it fires: the surface that showed the note may show another one by now, or none.
        const view = this.viewOf(key);
        if (view !== undefined && this.docs.get(key)?.recheck(view.state.doc.toString()) === true) {
          this.pushAll(key);
          this.bump();
        }
      }, RECHECK_IDLE_MS),
    );
  }

  /** Drops a note's pending look for waiting changes ({@link recheckSoon}). */
  private cancelRecheck(key: string): void {
    clearTimeout(this.rechecks.get(key));
    this.rechecks.delete(key);
  }

  ngOnDestroy(): void {
    for (const key of [...this.rechecks.keys()]) {
      this.cancelRecheck(key);
    }
  }

  /** The floating button / shortcut: start a new comment on a selection. */
  startComment(view: EditorView, range: { from: number; to: number; text: string }): boolean {
    const key = this.keyOf(view);
    if (key === undefined || key !== this.currentKey() || this.docs.get(key)?.writable === false) {
      return false;
    }
    this.draft.set({ key, ...range });
    this.draftView = view;
    this.activeId.set(null);
    // At once, not at the next change detection: the lane opens with the composer, and the caller asks whether it did.
    this.pushTo(view);
    return true;
  }

  /** req-831: the pointer came onto the card, a bar or a dot of thread `id` in the note `key`, or left them (`null`). */
  hover(key: string | null, id: string | null): void {
    const next = key === null || id === null ? null : { key, id };
    const now = this.hovered();
    if ((now?.key ?? null) !== (next?.key ?? null) || (now?.id ?? null) !== (next?.id ?? null)) {
      this.hovered.set(next);
    }
  }

  /** req-831: the reply field of thread `rootId` is closed (it was settled or removed). */
  closeReply(rootId: string): void {
    if (this.replyFor() === rootId) {
      this.replyFor.set(null);
    }
  }

  /** D-179: drops the draft and gives the focus back to the editor it came from, at the commented text. */
  dropDraft(): void {
    const draft = this.draft();
    const view = this.draftView;
    this.draft.set(null);
    this.draftView = null;
    if (draft !== null && view !== null && this.views.has(view)) {
      const end = view.state.doc.length;
      view.dispatch({ selection: { anchor: Math.min(draft.from, end), head: Math.min(draft.to, end) } });
      view.focus();
    }
  }

  /**
   * req-849: the owner's messages on the note `key` that Pia has not had, by thread, in the order of the text —
   * new comments of his, his replies in any thread ({@link unsentIds}). A send under way carries what it took;
   * what he writes meanwhile waits for the next.
   */
  unsentOf(key: string | null): { readonly threadId: string; readonly ids: readonly string[] }[] {
    this.version();
    const review = key === null ? undefined : this.docs.get(key);
    if (review === undefined || !review.writable) {
      return [];
    }
    const owner = this.owner();
    const carrying = this.carrying();
    return review
      .threads()
      .map((t) => ({ threadId: t.root.id, ids: unsentIds(t, owner).filter((id) => !carrying.has(id)) }))
      .filter((t) => t.ids.length > 0);
  }

  /** req-849: how many of his messages on the note `key` wait for a send — the bar's button counts them. */
  unsentCount(key: string | null): number {
    return this.unsentOf(key).reduce((sum, t) => sum + t.ids.length, 0);
  }

  /** req-849: whether the message `id` of the note `key` waits for a send — its card carries the dot. */
  isUnsent(id: string, key: string | null = this.currentKey()): boolean {
    return this.unsentOf(key).some((t) => t.ids.includes(id));
  }

  /** req-849: whether someone answers a send at all (a plugin registered, SDK 1.120) — the bar's button stands only then. */
  canSend(): boolean {
    return this.revisers.available();
  }

  /** req-849: whether a send of the note `key` is under way. */
  isSending(key: string | null): boolean {
    return key !== null && this.sending().has(key);
  }

  /**
   * req-849 (reverses req-699's *a reply is answered at once*): every message of his on the note `key` that Pia
   * has not had goes to whoever answers, in one call — the threads they stand in, and the changes he rejected
   * since the last send. While she works they count as on their way; they are marked sent (`x_drey_handed`) once she
   * answered, in each thread with the comment tools. A thread that got no answer says so, and its messages were not sent. A model that
   * answered in words only: they go into the first thread that got nothing. No one registered, or the model off:
   * nothing is sent and nothing marked.
   */
  async sendAll(key: string | null = this.currentKey()): Promise<void> {
    const doc = key === null ? null : this.editor.docFor(key);
    const review = key === null ? undefined : this.docs.get(key);
    const unsent = this.unsentOf(key);
    if (key === null || doc === null || doc.vaultId === null || review === undefined || unsent.length === 0 || this.sends.has(key)) {
      return;
    }
    const threadIds = unsent.map((t) => t.threadId);
    const threads = this.openThreadInfos(key).filter((t) => threadIds.includes(t.id));
    const carried = review.rejectedUnhanded();
    // Every place of a rejected change goes back as it was proposed (req-830).
    const rejected = carried.flatMap((c) =>
      placesOf(c).map((place) => ({
        quote: place.selected_text ?? place.anchored_text ?? '',
        proposed: place.proposed,
        insertAfter: place.insertAfter,
      })),
    );
    const answer = this.revisers.revise({ vaultId: doc.vaultId, path: doc.path, threads, send: { threadIds, rejected } });
    if (answer === null) {
      return;
    }
    const running = { answer, stopped: false };
    this.sends.set(key, running);
    this.setMark(this.sending, key, true);
    for (const id of threadIds) {
      this.setMark(this.unanswered, answerKey(key, id), false);
      this.setMark(this.answering, answerKey(key, id), true);
    }
    for (const id of unsent.flatMap((t) => t.ids)) {
      this.setMark(this.carrying, id, true);
    }
    const before = new Map(threads.map((t) => [t.id, new Set(this.messageIds(review, t.id))] as const));
    const result = await answer.done.catch(() => null);
    this.sends.delete(key);
    this.setMark(this.sending, key, false);
    for (const id of threadIds) {
      this.setMark(this.answering, answerKey(key, id), false);
    }
    // The comment tools wrote the sidecar in the main process: read what stands there now.
    await this.reload(key);
    await this.settleSend(key, { unsent, before, rejected: carried.map((c) => c.id), stopped: running.stopped }, result);
    for (const id of unsent.flatMap((t) => t.ids)) {
      this.setMark(this.carrying, id, false);
    }
  }

  private messageIds(review: ReviewDoc, rootId: string): string[] {
    const thread = review.threads().find((t) => t.root.id === rootId);
    return thread === undefined ? [] : [thread.root, ...thread.replies].map((m) => m.id);
  }

  /**
   * req-849: after a send — the words of a model without tools into the first thread that got nothing; the messages of
   * the threads she answered are marked sent, the rest say so and count as not sent. A message he wrote himself
   * meanwhile is no answer. The rejected changes she was told of are marked once she was heard at all.
   */
  private async settleSend(key: string, sent: SentTurn, result: { readonly text: string; readonly author: string } | null): Promise<void> {
    const review = this.docs.get(key);
    if (review === undefined || !review.writable) {
      return;
    }
    const now = review.threads();
    let text = result?.text.trim() ?? '';
    const handed: string[] = [];
    let heard = result !== null && !sent.stopped;
    for (const { threadId, ids } of sent.unsent) {
      const after = now.find((t) => t.root.id === threadId);
      if (after === undefined) {
        continue;
      }
      const answered = after.replies.some((m) => sent.before.get(threadId)?.has(m.id) !== true && m.author !== this.owner());
      heard ||= answered;
      if (answered || after.root.resolved) {
        handed.push(...ids);
      } else if (text !== '') {
        review.reply(threadId, result?.author ?? '', text);
        text = '';
        handed.push(...ids);
      } else if (!sent.stopped) {
        this.setMark(this.unanswered, answerKey(key, threadId), true);
      }
    }
    const known = new Set(review.comments().map((c) => c.id));
    review.markHanded([...handed, ...(heard ? sent.rejected : [])].filter((id) => known.has(id)));
    await this.write(key);
  }

  /** req-699: whether thread `rootId` of the note `key` (the active one by default, req-831) is being answered — a send carried it (req-849). */
  isAnswering(rootId: string, key: string | null = this.currentKey()): boolean {
    return key !== null && this.answering().has(answerKey(key, rootId));
  }

  /** req-699: whether the last send got no answer in thread `rootId` of the note `key`. */
  isUnanswered(rootId: string, key: string | null = this.currentKey()): boolean {
    return key !== null && this.unanswered().has(answerKey(key, rootId));
  }

  /** req-849: Stop on the bar's button — there is no timeout on generation (ADR-0014), so the owner can end a send. */
  stopSend(key: string | null = this.currentKey()): void {
    const running = key === null ? undefined : this.sends.get(key);
    if (running !== undefined) {
      running.stopped = true;
      running.answer.cancel();
    }
  }

  private setMark(target: { update(fn: (set: ReadonlySet<string>) => ReadonlySet<string>): void }, mark: string, on: boolean): void {
    target.update((set) => {
      const next = new Set(set);
      if (on) {
        next.add(mark);
      } else {
        next.delete(mark);
      }
      return next;
    });
  }

  /** The per-change toolbar's *Reply*, or the card's: the change becomes active and its reply field in the lane's card opens and takes the focus. */
  requestReply(id: string, key: string | null = this.currentKey()): void {
    this.replyFor.set(id);
    this.replyFocus.update((n) => n + 1);
    if (key === null) {
      return;
    }
    if (key === this.currentKey()) {
      this.activate(id, true);
      return;
    }
    // A side column's note: its passage comes into view there.
    const at = this.docs.get(key)?.threads().find((t) => t.root.id === id)?.place.from;
    if (at !== undefined) {
      this.viewOf(key)?.dispatch({ effects: [CmEditorView.scrollIntoView(at, { y: 'center' })] });
    }
  }

  private openThreadInfos(key: string): CommentThreadInfo[] {
    const doc = this.editor.docFor(key);
    const review = this.docs.get(key) ?? null;
    if (doc === null || review === null) {
      return [];
    }
    const starts = lineStarts(doc.bufferContent);
    return review
      .threads()
      .filter((t) => !t.root.resolved)
      .map((t) => {
        const places = placesOf(t.root);
        const placeInfo = (place: (typeof places)[number]) => ({
          quote: place.selected_text ?? place.anchored_text ?? '',
          proposed: place.proposed,
          insertAfter: place.insertAfter,
        });
        return {
          id: t.root.id,
          quote: t.quote,
          line: t.place.from === undefined ? null : lineAt(starts, t.place.from),
          detached: t.place.status === 'detached',
          messages: [t.root, ...t.replies].map((m) => ({ author: m.author, timestamp: m.timestamp, text: m.text })),
          ...(places.length === 0
            ? {}
            : { suggestion: { proposed: places[0]!.proposed, insertAfter: places[0]!.insertAfter, ...(places.length > 1 ? { places: places.map(placeInfo) } : {}) } }),
        };
      });
  }

  /** The heading of the section a thread of the active note points into (a suggestion card's head). */
  sectionOf(id: string): string {
    const key = this.currentKey();
    const doc = key === null ? null : this.editor.docFor(key);
    return doc === null ? '' : (this.current()?.sectionOf(id, doc.bufferContent) ?? '');
  }

  /** req-831: the heading of the section a change's `index`-th place points into (`''` before any heading or when detached). */
  sectionOfPlace(id: string, index: number): string {
    const key = this.currentKey();
    const doc = key === null ? null : this.editor.docFor(key);
    return doc === null ? '' : (this.current()?.sectionOfPlace(id, index, doc.bufferContent) ?? '');
  }

  /** The command: comment on the selection of `view`, when it shows a note that can take one. */
  /** req-440: the context menu's *Comment* row — a selection on a surface whose note takes comments now. */
  canCommentAt(view: EditorView): boolean {
    const key = this.keyOf(view);
    return !view.state.selection.main.empty && key !== undefined && key === this.currentKey() && this.docs.get(key)?.writable !== false;
  }

  commentOnSelection(view: EditorView): boolean {
    const range = view.state.selection.main;
    return !range.empty && this.startComment(view, { from: range.from, to: range.to, text: view.state.sliceDoc(range.from, range.to) });
  }

  async submitDraft(text: string): Promise<void> {
    const draft = this.draft();
    const review = draft === null ? undefined : this.docs.get(draft.key);
    if (draft === null || review === undefined || text.trim() === '') {
      return;
    }
    const buffer = this.editor.docFor(draft.key)?.bufferContent ?? '';
    const id = review.addComment(draft, await this.ownerName(), text.trim(), buffer);
    this.draft.set(null);
    await this.write(draft.key);
    this.activate(id);
  }

  /** A reply in thread `rootId` of the note `key` (the active one by default). */
  async reply(rootId: string, text: string, key: string | null = this.currentKey()): Promise<void> {
    const review = key === null ? undefined : this.docs.get(key);
    if (key === null || review === undefined || text.trim() === '') {
      return;
    }
    review.reply(rootId, await this.ownerName(), text.trim());
    this.setMark(this.unanswered, answerKey(key, rootId), false);
    // req-849: a reply only writes — it waits for the bar's *Send to Pia* with the rest.
    await this.write(key);
  }

  /**
   * Resolves or reopens a thread of the note `key` (the active one by default). D-283: a change opened again is placed
   * in the tab's text at once; one whose passage carries an open change stays settled, and a toast says why.
   */
  async setResolved(rootId: string, resolved: boolean, key: string | null = this.currentKey()): Promise<void> {
    const buffer = key === null ? undefined : this.editor.docFor(key)?.bufferContent;
    let block: ReopenBlock | null = null;
    await this.change((review) => (block = review.setResolved(rootId, resolved, buffer)), key);
    if (block !== null) {
      this.refusedReopen(block);
    }
    if (resolved && key === this.currentKey() && this.activeId() === rootId) {
      this.activate(null);
    }
    if (resolved) {
      this.closeReply(rootId);
    }
  }

  private refusedReopen(block: ReopenBlock): void {
    const text = block.reason === 'own' ? this.i18n.t('comments.reopen.refused.own') : this.i18n.t('comments.reopen.refused.other', { author: block.by.author });
    this.toasts.show({ text, kind: 'error' });
  }

  /** Deletes a comment of the note `key` (the active one by default), its replies with it. */
  async remove(id: string, key: string | null = this.currentKey()): Promise<void> {
    await this.change((review) => review.remove(id), key);
    this.closeReply(id);
  }

  /** The note's comments, loaded if needed (`undefined`: the tab cannot carry any). */
  async load(key: string): Promise<ReviewDoc | undefined> {
    await this.ensureLoaded(key);
    return this.docs.get(key);
  }

  /** The note's comments as their file has them now: read again before a decision is made on them. */
  async latest(key: string): Promise<ReviewDoc | undefined> {
    await this.reload(key);
    return this.docs.get(key);
  }

  /** A note that is open in no tab, with its comments; null when there is no such note. */
  closedNote(key: string): Promise<ClosedNote | null> {
    return readClosedNote(key, this.outbox);
  }

  /** Writes what was changed in the comments of a note that is open in no tab. */
  async persistClosed(key: string, { review }: ClosedNote): Promise<void> {
    const ops = review?.takeOps() ?? [];
    if (ops.length > 0) {
      this.outbox.add(key, ops);
      await this.outbox.flush(key);
    }
  }

  /** A surface showing the note `key`, to put an accepted suggestion into (undoable there). */
  viewOf(key: string): EditorView | undefined {
    return [...this.views].find(([, keyOf]) => keyOf() === key)?.[0];
  }

  /** The note's comments if they are loaded (its tab was active), else `null`. */
  loadedFor(key: string): ReviewDoc | null {
    return this.docs.get(key) ?? null;
  }

  /** req-831: the models' version — a view that reads a note's threads in a computed depends on it, as {@link current} does. */
  revision(): number {
    return this.version();
  }

  /** Draws the note's threads anew after the caller changed where they stand (a change found not to fit); writes nothing. */
  refresh(key: string): void {
    this.pushAll(key);
    this.bump();
  }

  /** Writes the note's sidecar after a change the caller made to its model. */
  persist(key: string): Promise<void> {
    return this.write(key);
  }

  /** Activates a card: its passage is drawn strong and scrolled into view. */
  activate(id: string | null, reveal = false): void {
    if (id === DRAFT_MARK) {
      return;
    }
    this.activeId.set(id);
    const key = this.currentKey();
    const thread = id === null || key === null ? undefined : this.docs.get(key)?.threads().find((t) => t.root.id === id);
    for (const [view, keyOf] of this.views) {
      if (keyOf() !== key) {
        continue;
      }
      // The card under the pointer outranks the active one in the text; this puts the new state into the view at once.
      this.pushTo(view);
      if (reveal && thread !== undefined && thread.place.from !== undefined) {
        view.dispatch({ effects: [CmEditorView.scrollIntoView(thread.place.from, { y: 'center' })] });
      }
    }
  }

  /** req-831: a place of a change, named by its index, is where the note's view scrolls to — a click on it in the card. */
  revealPlace(id: string, index: number, key: string | null = this.currentKey()): void {
    const at = key === null ? undefined : this.docs.get(key)?.placesOf(id)[index];
    if (key === null || at === undefined || at.from === undefined) {
      return;
    }
    if (key === this.currentKey()) {
      this.activate(id);
    }
    this.viewOf(key)?.dispatch({ effects: [CmEditorView.scrollIntoView(at.from, { y: 'center' })] });
  }

  private async change(apply: (review: ReviewDoc) => void, key: string | null = this.currentKey()): Promise<void> {
    const review = key === null ? undefined : this.docs.get(key);
    if (key === null || review === undefined) {
      return;
    }
    apply(review);
    await this.write(key);
  }

  private async ensureLoaded(key: string): Promise<void> {
    if (!this.docs.has(key)) {
      await this.reload(key);
    }
  }

  private reload(key: string): Promise<void> {
    return this.outbox.inTurn(key, () => this.readFile(key));
  }

  private async readFile(key: string): Promise<void> {
    const doc = this.editor.docFor(key);
    if (doc === null || doc.vaultId === null) {
      return;
    }
    const vaultId = doc.vaultId;
    const read = await Promise.resolve()
      .then(() => window.dreyApi.readReviewSidecar(vaultId, doc.path))
      .then((text) => ({ text }))
      .catch(() => null);
    const { ReviewDoc } = await import('./review-doc');
    await this.outbox.ready;
    const fresh = this.editor.docFor(key);
    const buffer = fresh?.bufferContent ?? doc.bufferContent;
    const open = this.docs.get(key);
    const waiting = this.outbox.pending(key);
    if (open === undefined) {
      const review = ReviewDoc.read(doc.path, read?.text ?? null, buffer);
      if (waiting.length > 0) {
        review.adopt(read?.text ?? null, buffer, false, waiting);
      }
      this.docs.set(key, review);
    } else if (read !== null) {
      // An open change stays where the editor carried it (unsaved edits above it), if its text still stands there.
      this.sayMissed(key, open.adopt(read.text, buffer, false, waiting));
    }
    this.savedSeen.set(key, fresh?.savedContent ?? doc.savedContent);
    this.pushAll(key);
    this.bump();
  }

  /** How many open changes the note has — one per change, whatever its places (req-830). */
  private openChangeCount(key: string): number {
    const review = this.docs.get(key);
    return review === undefined ? 0 : review.threads().filter((t) => !t.root.resolved && isSuggestion(t.root)).length;
  }

  private async write(key: string): Promise<void> {
    const review = this.docs.get(key);
    const doc = this.editor.docFor(key);
    this.pushAll(key);
    this.bump();
    if (review === undefined || doc === null || doc.vaultId === null || !review.writable) {
      return;
    }
    const ops = review.takeOps();
    if (ops.length > 0) {
      this.outbox.add(key, ops);
      await this.outbox.flush(key);
    }
  }

  /** What was changed here went into the comments file as it stands: the note shows the file, other writers' comments included. */
  private onWritten(key: string, { text, missed }: AppliedOps): void {
    const late = this.docs.get(key)?.adopt(text, this.editor.docFor(key)?.bufferContent ?? '', true, this.outbox.pending(key)) ?? [];
    this.pushAll(key);
    this.bump();
    this.sayMissed(key, [...missed, ...late]);
  }

  /** Whether the last write of the note's comments failed: the bar says so. */
  writeFailed(key: string | null): boolean {
    return key !== null && this.outbox.failed().has(key);
  }

  /** Something he decided no longer fits the file: another writer settled, changed or removed that thread first. */
  private sayMissed(key: string, missed: readonly MissedOp[]): void {
    const count = missedDecisions(missed).length;
    if (count > 0) {
      const text = key === this.currentKey() ? this.i18n.t('comments.changed_meanwhile', { count }) : this.i18n.t('comments.changed_meanwhile_in', { count, path: pathOfKey(key) });
      this.toasts.show({ text, kind: 'error' });
    }
  }

  /** A note was saved: its sidecar's line fields follow the saved text. */
  private onDocsChanged(docs: readonly { key: string; savedContent: string; bufferContent: string }[]): void {
    for (const doc of docs) {
      const review = this.docs.get(doc.key);
      if (review === undefined || this.savedSeen.get(doc.key) === doc.savedContent) {
        continue;
      }
      this.savedSeen.set(doc.key, doc.savedContent);
      if (doc.savedContent === doc.bufferContent && review.writable && review.syncLineFields(doc.savedContent)) {
        void this.write(doc.key);
      } else if (this.outbox.failed().has(doc.key)) {
        void this.outbox.flush(doc.key);
      }
    }
    for (const key of [...this.docs.keys()]) {
      if (!docs.some((d) => d.key === key)) {
        this.docs.delete(key);
        this.cancelRecheck(key);
        this.savedSeen.delete(key);
      }
    }
  }

  private pushAll(key: string | null): void {
    for (const [view, keyOf] of this.views) {
      if (keyOf() === key) {
        this.pushTo(view);
      }
    }
  }

  private pushEverywhere(): void {
    for (const [view] of this.views) {
      this.pushTo(view);
    }
  }

  private pushTo(view: EditorView): void {
    const key = this.keyOf(view);
    const review = key === undefined ? undefined : this.docs.get(key);
    const marks = review?.marks() ?? [];
    // req-831: the settled threads stand as cards only, and only while *Show resolved* is on.
    if (review !== undefined && this.showResolved()) {
      marks.push(...review.settledMarks());
    }
    const draft = this.draft();
    // The passage a new comment is being written on is drawn strong (board Comment states 2).
    if (draft !== null && draft.key === key) {
      marks.push({ id: DRAFT_MARK, from: draft.from, to: draft.to, kind: 'comment' });
    }
    // What the text marks: the passage being commented, else the active card; the card under the pointer beside it.
    const active = draft !== null && draft.key === key ? DRAFT_MARK : key === this.currentKey() ? this.activeId() : null;
    const over = this.hovered();
    const hovered = over !== null && over.key === key ? over.id : null;
    // Source is plain source (req-361): there the text shows a change as it stands — the old words struck, the new
    // underlined — whatever the machine's markup; Simple markup, which reads as accepted, is for the rendered note.
    const markup: ReviewMarkup = key === undefined ? this.prefs.reviewMarkup() : this.markupFor(key);
    view.dispatch({
      effects: [setReviewMarks.of(marks), setActiveReviewMark.of(active), setHoveredReviewMark.of(hovered), setReviewMarkup.of(markup)],
    });
  }

  /** req-831: the markup the note `key`'s views show — the machine's choice, except in Source. */
  private markupFor(key: string): ReviewMarkup {
    return this.editor.docFor(key)?.viewMode === 'source' ? 'all' : this.prefs.reviewMarkup();
  }

  private ownerName(): Promise<string> {
    this.author ??= window.dreyApi.reviewAuthor().catch(() => '');
    return this.author;
  }

  private bump(): void {
    this.version.update((v) => v + 1);
  }
}
