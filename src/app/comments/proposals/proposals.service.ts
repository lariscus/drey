import { Injectable, computed, effect, inject, signal, untracked, type OnDestroy } from '@angular/core';
import type { TextEdit } from '../../../../shared/change-blocks';
import type { AcceptOutcome } from '../../../../shared/ipc/change-steps';
import type { MessageKey } from '../../../../shared/i18n';
import type { SeenPlace, SuggestionOutcome } from '../../../../shared/review';
import type { NoteProposals } from '../../changes-view';
import { EditorPrefsService } from '../../editor/editor-prefs.service';
import { I18nService } from '../../i18n';
import { EditorService } from '../../services/editor.service';
import { pathOfKey, takesNoText, vaultIdOfKey, type OpenDoc } from '../../services/open-doc';
import { ToastService } from '../../states';
import { CommentsService } from '../comments.service';
import type { ReviewDoc } from '../review-doc';
import { acceptPlan, waitingIn, type Waiting, type WaitingAnswer, type WaitingUnit } from './waiting-units';

/** How long the text stays still before the proposals are looked for again. */
const RECOUNT_IDLE_MS = 300;

/** How much of the old words an answer names. */
const OLD_CHARS = 80;

/**
 * What waits for his word in the open notes: the proposals and the questions of their comment files. Accept hands the
 * edits to main, which writes them like a request's change, with the text before as a step; the comment file learns of
 * it only when that is done. Reject and a question put away change the comment file alone.
 */
@Injectable({ providedIn: 'root' })
export class ProposalsService implements OnDestroy {
  private readonly comments = inject(CommentsService);
  private readonly editor = inject(EditorService);
  private readonly prefs = inject(EditorPrefsService);
  private readonly i18n = inject(I18nService);
  private readonly toasts = inject(ToastService);
  private readonly notes = signal<ReadonlyMap<string, Waiting>>(new Map());
  private readonly recounts = new Map<string, ReturnType<typeof setTimeout>>();
  /** What each note and its comments were when they were last looked at. */
  private readonly looked = new Map<string, { readonly revision: number; readonly text: string }>();
  /** The proposals whose decision is on its way: a second press on one is the same press. */
  private readonly deciding = new Set<string>();
  /** One decision after the other: the second one reads what the first has written. */
  private last: Promise<unknown> = Promise.resolve();

  constructor() {
    effect(() => {
      this.comments.revision();
      const docs = this.editor.openDocs();
      untracked(() => this.follow(docs));
    });
  }

  ngOnDestroy(): void {
    this.recounts.forEach((timer) => clearTimeout(timer));
  }

  /** What waits in the note of a tab; null: nothing, or he has hidden it. */
  of(key: string | null): Waiting | null {
    const waiting = key === null || this.prefs.reviewMarkup() === 'hidden' ? undefined : this.notes().get(key);
    return waiting === undefined || waiting.units.length + waiting.questions.length === 0 ? null : waiting;
  }

  /** Every open note something waits in, as the drawing takes it. */
  readonly shownNotes = computed<ReadonlyMap<string, NoteProposals>>(() => {
    const shown = new Map<string, NoteProposals>();
    for (const key of this.notes().keys()) {
      const waiting = this.of(key);
      if (waiting !== null) {
        shown.set(key, this.drawn(key, waiting));
      }
    }
    return shown;
  });

  accept(key: string, pressed: readonly string[]): Promise<void> {
    return this.decide(pressed, async (ids) => {
      const review = await this.comments.latest(key);
      const doc = this.editor.docFor(key);
      if (review === undefined || !review.writable || doc === null || takesNoText(doc)) {
        return;
      }
      const waiting = waitingIn(review, doc.bufferContent);
      const wanted = new Set(ids);
      const missing = ids.filter((id) => !waiting.units.some((unit) => unit.id === id)).length;
      if (missing > 0) {
        // Another writer changed the proposal, or his own typing its place: what he pressed is not there any more.
        this.say('comments.suggest.changed', missing);
      }
      const { edits, settled, stood, twins } = acceptPlan(waiting, wanted);
      if (edits.length === 0 || (await this.write(key, doc.bufferContent, edits))) {
        await this.settle(key, settled, 'accepted');
        if (stood > 0) {
          this.toasts.show({ text: this.i18n.t('proposals.stood', { count: stood }) });
        }
        if (twins > 0) {
          this.toasts.show({ text: this.i18n.t('proposals.twins', { count: twins }) });
        }
      }
      this.recount(key);
    });
  }

  reject(key: string, pressed: readonly string[]): Promise<void> {
    const shown = this.notes().get(key)?.units ?? [];
    return this.decide(pressed, async (ids) => {
      await this.settle(key, shown.filter(({ id }) => ids.includes(id)), 'rejected');
      this.recount(key);
    });
  }

  /** Runs one decision on those of `pressed` that none is on its way for. */
  private decide(pressed: readonly string[], run: (ids: readonly string[]) => Promise<void>): Promise<void> {
    const ids = pressed.filter((id) => !this.deciding.has(id));
    ids.forEach((id) => this.deciding.add(id));
    return ids.length === 0 ? Promise.resolve() : this.inTurn(() => run(ids).finally(() => ids.forEach((id) => this.deciding.delete(id))));
  }

  /** The proposals of whole changes, by the ids of their comments. */
  idsOf(key: string, comments: readonly string[]): readonly string[] {
    if (!this.notes().has(key)) {
      this.recount(key);
    }
    return this.notes().get(key)?.units.filter(({ commentId }) => comments.includes(commentId)).map(({ id }) => id) ?? [];
  }

  /** Writes one answer of a question into the note; the question is settled with it. */
  answer(key: string, id: string, index: number): Promise<void> {
    return this.inTurn(async () => {
      const review = await this.comments.latest(key);
      const doc = this.editor.docFor(key);
      if (review === undefined || !review.writable || doc === null || takesNoText(doc)) {
        return;
      }
      const question = waitingIn(review, doc.bufferContent).questions.find((one) => one.id === id);
      const edit = question?.answers[index]?.edit ?? null;
      if (edit === null) {
        this.say('comments.suggest.changed', 1);
      } else if (await this.write(key, doc.bufferContent, [edit])) {
        await this.comments.setResolved(id, true, key);
      }
      this.recount(key);
    });
  }

  resolve(key: string, id: string): Promise<void> {
    return this.inTurn(() => this.comments.setResolved(id, true, key));
  }

  /** Resolves when no decision is on its way any more. */
  async idle(): Promise<void> {
    await this.last;
  }

  private inTurn(run: () => Promise<void>): Promise<void> {
    const turn = this.last.then(run);
    this.last = turn.catch(() => undefined);
    return turn;
  }

  private async write(key: string, before: string, edits: readonly TextEdit[]): Promise<boolean> {
    const outcome: AcceptOutcome = await window.dreyApi.acceptProposed({ vaultId: vaultIdOfKey(key) ?? '', path: pathOfKey(key), before, edits }).catch(() => ({ kind: 'not-written' as const }));
    if (outcome.kind !== 'done') {
      this.toasts.show({ text: this.i18n.t('proposals.not_written'), kind: 'error' });
    }
    return outcome.kind === 'done';
  }

  /** The comment file learns what he decided; the note may have been closed while it was written. */
  private async settle(key: string, units: readonly WaitingUnit[], outcome: SuggestionOutcome): Promise<void> {
    const comments = [...new Set(units.map(({ commentId }) => commentId))];
    const settleIn = (review: ReviewDoc, text: string): void => {
      const placesOf = (id: string): SeenPlace[] => units.filter(({ commentId }) => commentId === id).flatMap(({ seen }) => seen);
      const lost = comments.filter((id) => !review.settlePart(id, placesOf(id), outcome, text));
      if (lost.length > 0) {
        this.say('comments.changed_meanwhile', lost.length);
      }
      comments.forEach((id) => this.comments.closeReply(id));
    };
    const review = this.comments.loadedFor(key);
    if (review !== null) {
      settleIn(review, this.editor.docFor(key)?.bufferContent ?? '');
      await this.comments.persist(key);
      return;
    }
    const closed = await this.comments.closedNote(key);
    if (closed?.review?.writable === true) {
      settleIn(closed.review, closed.text);
      await this.comments.persistClosed(key, closed);
    }
  }

  private follow(docs: readonly OpenDoc[]): void {
    const known = this.notes();
    const open = new Set(docs.map(({ key }) => key));
    [...this.looked.keys()].filter((key) => !open.has(key)).forEach((key) => this.looked.delete(key));
    if ([...known.keys()].some((key) => !open.has(key))) {
      this.notes.set(new Map([...known].filter(([key]) => open.has(key))));
    }
    for (const { key, bufferContent } of docs) {
      const now = known.get(key)?.now;
      const last = this.looked.get(key);
      if (this.comments.loadedFor(key) === null || (last?.text === bufferContent && last.revision === this.comments.revision())) {
        continue;
      }
      if (now === undefined || now === bufferContent) {
        this.recount(key);
      } else {
        clearTimeout(this.recounts.get(key));
        this.recounts.set(key, setTimeout(() => this.recount(key), RECOUNT_IDLE_MS));
      }
    }
  }

  private recount(key: string): void {
    clearTimeout(this.recounts.get(key));
    this.recounts.delete(key);
    const [review, doc] = [this.comments.loadedFor(key), this.editor.docFor(key)];
    if (review === null || doc === null) {
      return;
    }
    this.looked.set(key, { revision: this.comments.revision(), text: doc.bufferContent });
    const marked = review.marks().length;
    const waiting = waitingIn(review, doc.bufferContent);
    if (JSON.stringify(waiting) !== JSON.stringify(this.notes().get(key))) {
      this.notes.update((notes) => new Map(notes).set(key, waiting));
    }
    if (review.marks().length !== marked) {
      // A place lost its text or got it back: the marks beside the text follow.
      this.comments.refresh(key);
    }
  }

  private drawn(key: string, { now, units, questions }: Waiting): NoteProposals {
    return {
      now,
      proposals: units.filter(({ inText }) => inText).map(({ id, places, reason, state }) => ({
        id,
        places,
        reason,
        notice: state === 'open' ? null : this.i18n.t(state === 'stands' ? 'proposals.stands' : 'proposals.moved'),
        takes: state !== 'moved',
      })),
      questions: questions.map(({ id, from, to, text, answers }) => ({
        id,
        from,
        to,
        text,
        answers: answers.map((answer) => ({ text: this.wordsOf(answer), takes: answer.edit !== null })),
      })),
      accept: (id) => void this.accept(key, [id]),
      reject: (id) => void this.reject(key, [id]),
      take: (id, index) => void this.answer(key, id, index),
      resolve: (id) => void this.resolve(key, id),
    };
  }

  /** One answer in words: what comes, with what goes where the question's own passage does not show it. */
  private wordsOf({ label, text, old }: WaitingAnswer): string {
    const gone = old === null || old.length <= OLD_CHARS ? old : `${old.slice(0, OLD_CHARS - 1)}…`;
    if (gone === null) {
      return this.i18n.t('proposals.answer', { label, text });
    }
    return text === '' ? this.i18n.t('proposals.answer.removes', { label, old: gone }) : this.i18n.t('proposals.answer.instead', { label, text, old: gone });
  }

  private say(text: MessageKey, count: number): void {
    this.toasts.show({ text: this.i18n.t(text, { count }), kind: 'error' });
  }
}
