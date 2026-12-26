import { Injectable, computed, effect, inject, signal, untracked, type OnDestroy } from '@angular/core';
import type { Clash, ClashAnswer, StepRange } from '../../../shared/change-steps';
import type { ChangeStepsAt, UndoOutcome } from '../../../shared/ipc/change-steps';
import type { MessageKey } from '../../../shared/i18n';
import { I18nService } from '../i18n';
import type { NoteChanges } from '../changes-view';
import { EditorService } from '../services/editor.service';
import { docKey, type OpenDoc } from '../services/open-doc';
import { ToastService } from '../states';
import { NoteChange } from './note-change';

/** How long the text stays still before the places are counted again. */
export const RECOUNT_IDLE_MS = 300;

/** An Undo that waits for his answer: he wrote in the same places. */
export interface ClashQuestion {
  readonly path: string;
  readonly clashes: readonly Clash[];
  answer(answers: readonly ClashAnswer[] | null): void;
}

/**
 * What requests changed in the open notes: main keeps the steps, this side reads them for every open note, says what of
 * them still shows in its text, and asks main to take one back or let it stay. The bar, the margin, the line in the
 * chat and the comparison read this one service; none of them works out a change of its own.
 */
@Injectable({ providedIn: 'root' })
export class ChangesService implements OnDestroy {
  private readonly editor = inject(EditorService);
  private readonly toasts = inject(ToastService);
  private readonly i18n = inject(I18nService);
  private readonly notes = signal<ReadonlyMap<string, NoteChange>>(new Map());
  /** Where the notes of the steps are that the lines in the chat ask for; null: that step is not kept any more. */
  private readonly places = new Map<string, ChangeStepsAt | null>();
  private readonly recounts = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly listeners = new Set<() => void>();
  private readonly running = new Set<Promise<unknown>>();

  /** The question on screen; one at a time. */
  readonly question = signal<ClashQuestion | null>(null);

  constructor() {
    // For as long as the window lives, as this service does.
    window.dreyApi?.onChangeStepsChanged?.((at) => {
      this.track(this.read(at));
      this.track(this.findAgain());
    });
    effect(() => {
      const docs = this.editor.openDocs();
      untracked(() => this.follow(docs));
    });
  }

  ngOnDestroy(): void {
    this.recounts.forEach((timer) => clearTimeout(timer));
  }

  /** The change shown in the note of a tab; null while there is none. */
  of(key: string | null): NoteChange | null {
    const note = key === null ? undefined : this.notes().get(key);
    return note === undefined || note.shown() === null ? null : note;
  }

  /** Every open note that shows a change, as the drawing takes it: the text the places are in, and which of the two views. */
  readonly shownNotes = computed<ReadonlyMap<string, NoteChanges>>(() => {
    const shown = new Map<string, NoteChanges>();
    for (const [key, note] of this.notes()) {
      const [change, range, now, at] = [note.shown(), note.range(), note.now(), note.at];
      if (change !== null && range !== null && now !== null) {
        shown.set(key, { now, places: change.places, mode: note.view(), undo: (id) => void this.undo(at, range, id) });
      }
    }
    return shown;
  });

  /** The note of a step, wherever it was moved to; null: the text before it is not kept any more; `undefined` until main has answered. */
  noteOf(step: string): ChangeStepsAt | null | undefined {
    if (!this.places.has(step)) {
      this.track(this.find([step]));
    }
    return this.places.get(step);
  }

  /** Hears every change of the steps of a note. */
  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** Takes back a whole range, or one place of it by the program's own id; where he wrote in the same place he is asked. */
  async undo(at: ChangeStepsAt, range: StepRange, place?: string): Promise<void> {
    const request = { vaultId: at.vaultId, path: at.path, range, ...(place === undefined ? {} : { place }) };
    let outcome = await this.ask(() => window.dreyApi!.undoChangeSteps(request));
    while (outcome.kind === 'ask') {
      const { clashes } = outcome;
      const answers = await this.answersTo(at.path, clashes);
      if (answers === null) {
        return;
      }
      outcome = await this.ask(() => window.dreyApi!.undoChangeSteps({ ...request, settled: { clashes, answers } }));
    }
    if (outcome.kind === 'done' && outcome.unsaved && place === undefined) {
      this.notes().get(keyOf(at))?.takenBack(range);
    }
    if (outcome.kind === 'done') {
      // Not after the pause of typing: until then the marks of what is gone would still stand.
      this.recount(keyOf(at));
    }
    this.report(outcome);
  }

  async finish(at: ChangeStepsAt, range: StepRange): Promise<void> {
    await window.dreyApi?.finishChangeSteps(at, range);
  }

  openNote(at: ChangeStepsAt): void {
    void this.editor.openFile(at.path, at.vaultId);
  }

  /** Resolves when nothing is being read any more. */
  async idle(): Promise<void> {
    while (this.running.size > 0) {
      await Promise.all(this.running);
    }
  }

  private async ask(call: () => Promise<UndoOutcome>): Promise<UndoOutcome> {
    try {
      return await call();
    } catch {
      return { kind: 'not-written' };
    }
  }

  private answersTo(path: string, clashes: readonly Clash[]): Promise<readonly ClashAnswer[] | null> {
    this.question()?.answer(null);
    return new Promise((resolve) => {
      const question: ClashQuestion = {
        path,
        clashes,
        answer: (answers) => {
          this.question.update((shown) => (shown === question ? null : shown));
          resolve(answers);
        },
      };
      this.question.set(question);
    });
  }

  private report(outcome: Exclude<UndoOutcome, { kind: 'ask' }>): void {
    if (outcome.kind === 'done') {
      if (outcome.unsaved) {
        this.toasts.show({ text: this.i18n.t('changes.undone.unsaved') });
      }
      return;
    }
    const key: MessageKey = outcome.kind === 'gone' ? 'changes.undo.gone' : 'changes.undo.not_written';
    this.toasts.show({ text: this.i18n.t(key), kind: 'error' });
  }

  /** Reads the steps of notes that opened, forgets those that closed, and counts again where the text moved. */
  private follow(docs: readonly OpenDoc[]): void {
    const open = new Map(docs.filter((doc) => doc.kind === 'text' && doc.vaultId !== null && doc.vaultId !== '' && doc.external !== true).map((doc) => [doc.key, doc]));
    const known = this.notes();
    if ([...known.keys()].some((key) => !open.has(key)) || [...open.keys()].some((key) => !known.has(key))) {
      this.notes.set(new Map([...open].map(([key, doc]) => [key, known.get(key) ?? new NoteChange({ vaultId: doc.vaultId!, path: doc.path })])));
    }
    for (const [key, doc] of open) {
      const note = known.get(key);
      if (note === undefined) {
        this.track(this.read({ vaultId: doc.vaultId!, path: doc.path }));
        continue;
      }
      const undone = doc.bufferContent === doc.savedContent ? note.saved(doc.bufferContent) : null;
      if (undone !== null) {
        this.track(this.finish(note.at, undone));
      }
      if (note.steps().length > 0 && note.now() !== doc.bufferContent) {
        this.recountSoon(key);
      }
    }
  }

  private recountSoon(key: string): void {
    clearTimeout(this.recounts.get(key));
    this.recounts.set(
      key,
      setTimeout(() => {
        this.recounts.delete(key);
        this.recount(key);
      }, RECOUNT_IDLE_MS),
    );
  }

  private recount(key: string): void {
    const doc = this.editor.docFor(key);
    if (doc !== null) {
      this.notes().get(key)?.typed(doc.bufferContent);
    }
  }

  private async read(at: ChangeStepsAt): Promise<void> {
    const steps = (await window.dreyApi?.listChangeSteps?.(at)) ?? [];
    const key = keyOf(at);
    const doc = this.editor.docFor(key);
    if (doc !== null) {
      this.notes().get(key)?.take(steps, doc.bufferContent);
    }
    this.listeners.forEach((listener) => listener());
  }

  /** A note was renamed, or steps went: a step that is gone never comes back, so only the others are asked for. */
  private findAgain(): Promise<void> {
    return this.find([...this.places].flatMap(([step, at]) => (at === null ? [] : [step])));
  }

  private async find(steps: readonly string[]): Promise<void> {
    if (steps.length === 0) {
      return;
    }
    await Promise.all(steps.map(async (step) => this.places.set(step, (await window.dreyApi?.findChangeStep?.(step)) ?? null)));
    this.listeners.forEach((listener) => listener());
  }

  private track(work: Promise<unknown>): void {
    const run: Promise<unknown> = work.catch(() => undefined).finally(() => this.running.delete(run));
    this.running.add(run);
  }
}

const keyOf = (at: ChangeStepsAt): string => docKey(at.vaultId, at.path);
