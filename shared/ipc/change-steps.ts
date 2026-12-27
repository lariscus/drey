/**
 * IPC contract, the steps of a note: what a request changed in it, kept with the text before until the owner says
 * *Done* or takes it back (`shared/ipc-api.ts` is the barrel).
 */
import type { TextEdit } from '../change-blocks';
import type { ChangeStep, Clash, ClashAnswer, StepRange } from '../change-steps';

export interface ChangeStepsAt {
  readonly vaultId: string;
  readonly path: string;
}

/** What is taken back: whole steps, or one place of them by the program's own id. */
export interface UndoRequest extends ChangeStepsAt {
  readonly range: StepRange;
  readonly place?: string;
  /** His answers to an `ask`, with the clashes it showed: another text by now is asked about again. */
  readonly settled?: { readonly clashes: readonly Clash[]; readonly answers: readonly ClashAnswer[] };
}

export type UndoOutcome =
  /** `unsaved`: the tab holds it and is not saved, because it held unsaved typing. */
  | { readonly kind: 'done'; readonly unsaved: boolean }
  /** He wrote in the same places: he decides, one answer per clash. Nothing is written yet. */
  | { readonly kind: 'ask'; readonly clashes: readonly Clash[] }
  /** The step, the place or the note is not there any more. */
  | { readonly kind: 'gone' }
  /** The note changed at that moment, or its tab or its file did not take the text: nothing was lost, he can try again. */
  | { readonly kind: 'not-written' };

/** Proposals he accepts: the edits, and the whole text they were worked out in. */
export interface AcceptRequest extends ChangeStepsAt {
  readonly before: string;
  /** In order, never overlapping. */
  readonly edits: readonly TextEdit[];
}

export type AcceptOutcome =
  /** `unsaved`: the tab holds it and is not saved, because it held unsaved typing. */
  | { readonly kind: 'done'; readonly unsaved: boolean }
  /** The note reads differently by now, so the edits may not fit it any more: nothing was written. */
  | { readonly kind: 'changed' }
  | { readonly kind: 'gone' }
  /** The text before could not be kept, or the tab or the file did not take the text: nothing was written. */
  | { readonly kind: 'not-written' };

export interface ChangeStepsIpc {
  /** The open steps of a note, oldest first. */
  listChangeSteps(at: ChangeStepsAt): Promise<readonly ChangeStep[]>;
  /** Where the note of a step is now, also after a rename; null: the text before it is not kept any more. */
  findChangeStep(stepId: string): Promise<ChangeStepsAt | null>;
  undoChangeSteps(request: UndoRequest): Promise<UndoOutcome>;
  /** Writes accepted proposals into the note and keeps the text before as one step. */
  acceptProposed(request: AcceptRequest): Promise<AcceptOutcome>;
  /** The changes stay: the steps are forgotten, the note is not touched. */
  finishChangeSteps(at: ChangeStepsAt, range: StepRange): Promise<void>;
  /** Subscribes to notes whose steps changed; returns the unsubscribe. */
  onChangeStepsChanged(listener: (at: ChangeStepsAt) => void): () => void;
}
