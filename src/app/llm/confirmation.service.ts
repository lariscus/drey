import { Injectable, computed, signal } from '@angular/core';
import type { ActionResultKind } from '../../../shared/llm';

/**
 * One change awaiting the user's yes/no, for the shared confirmation
 * dialog. `previewStyle` picks the view: `'localized'` -> inline line diff
 * of the affected lines; `'document'` -> side-by-side before/after.
 */
export interface ConfirmationRequest {
  title: string;
  /** Sub-line under the title, e.g. "Add tags: #foo, #bar". */
  summary?: string;
  /** A small tag beside the title — the Private mark of ADR-0141 rule 3. */
  tag?: string;
  /** Why he is asked, where the change itself does not say it. */
  reason?: string;
  previewStyle: ActionResultKind;
  before: string;
  after: string;
}

/** One question and who waits for its answer. */
interface Question {
  readonly shown: ConfirmationRequest;
  /** It is on the screen, no longer behind another. */
  onScreen?(): void;
  answer(confirmed: boolean): void;
}

/**
 * The single confirmation mechanism for a proposed rewrite --
 * one dialog, no parallel implementations. `request()` shows the dialog and resolves to
 * the user's choice; callers `await` it and apply the change (or not).
 * One dialog at a time: a question that comes while another is open waits behind it, and the open one keeps its place.
 */
@Injectable({ providedIn: 'root' })
export class ConfirmationService {
  private readonly queue = signal<readonly Question[]>([]);
  readonly pending = computed(() => this.queue()[0]?.shown ?? null);
  private told: Question | undefined;

  /**
   * `withdrawn`: nobody waits for the answer any more, so the question goes; it resolves to no. `onScreen`: called once
   * the question is the one he sees.
   */
  request(req: ConfirmationRequest, withdrawn?: AbortSignal, onScreen?: () => void): Promise<boolean> {
    if (withdrawn?.aborted === true) {
      return Promise.resolve(false);
    }
    return new Promise<boolean>((resolve) => {
      const back = (): void => this.settle(question, false);
      const question: Question = {
        shown: req,
        onScreen,
        answer: (confirmed) => {
          withdrawn?.removeEventListener('abort', back);
          resolve(confirmed);
        },
      };
      withdrawn?.addEventListener('abort', back, { once: true });
      this.change((queue) => [...queue, question]);
    });
  }

  /** Accept. */
  confirm(): void {
    this.settle(this.queue()[0], true);
  }

  cancel(): void {
    this.settle(this.queue()[0], false);
  }

  private settle(question: Question | undefined, confirmed: boolean): void {
    if (question === undefined) {
      return;
    }
    this.change((queue) => queue.filter((other) => other !== question));
    question.answer(confirmed);
  }

  private change(to: (queue: readonly Question[]) => readonly Question[]): void {
    this.queue.update(to);
    const [first] = this.queue();
    if (first !== this.told) {
      this.told = first;
      first?.onScreen?.();
    }
  }
}
