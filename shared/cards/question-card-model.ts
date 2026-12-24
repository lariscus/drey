/**
 * req-895: the one question card's model. Every place that asks the owner a
 * question -- Pia in a note chat, a worker in the ticket chat, the ticket page, Mission Control and the phone --
 * draws it from this view and these rules (owner, 2026-12-12):
 *
 * - a closed question lists its answers with the recommended one first, its reason under it;
 * - nothing is picked in advance, and Send stays off until something is chosen;
 * - the field for the owner's own answer is always there, and typing in it chooses it;
 * - each question says whether it takes one answer or several;
 * - an open question shows the field alone; an answered one shows the answer and no controls.
 *
 * Pure data and pure functions: the DOM is `libs/cards/`, plugins reach it as `api.ui.createQuestionCard`.
 */

/** One answer, or any number of them (the marks: a circle, a square). */
export type QuestionMode = 'one' | 'several';

/** The context line beside the title: quiet, or in the colour of what waits for the owner. */
export type QuestionTone = 'quiet' | 'needs-you';

export interface QuestionContext {
  /** `blocks P2 Placement engine`, `the run waits`. */
  readonly text: string;
  readonly tone?: QuestionTone;
}

export interface QuestionOption {
  readonly label: string;
}

/** The answer the asker recommends, by its index in `options`, and why. */
export interface QuestionRecommendation {
  readonly index: number;
  readonly reason?: string;
}

/** What the owner answered: the picked options by their index in `options`, and his own words. */
export interface QuestionAnswer {
  readonly picks: readonly number[];
  readonly own?: string;
}

/** What a question card shows. */
export interface QuestionCardView {
  /** The question's short head: `Several windows of one case file`. */
  readonly title: string;
  readonly context?: QuestionContext;
  /** The question itself, under the head. */
  readonly text?: string;
  /** The answers to pick from; none makes an open question (the field alone). */
  readonly options?: readonly QuestionOption[];
  readonly recommended?: QuestionRecommendation;
  /** Default `one`. */
  readonly mode?: QuestionMode;
  /** Set once he has answered: the card shows the answer and no controls. */
  readonly answered?: QuestionAnswer;
}

/** The card's three forms. */
export type QuestionShape = 'closed' | 'open' | 'answered';

export function shapeOf(view: QuestionCardView): QuestionShape {
  if (view.answered !== undefined) {
    return 'answered';
  }
  return (view.options?.length ?? 0) > 0 ? 'closed' : 'open';
}

export function modeOf(view: QuestionCardView): QuestionMode {
  return view.mode ?? 'one';
}

/** An option in the order the card draws it. `index` stays its index in `view.options`. */
export interface OrderedOption {
  readonly index: number;
  readonly label: string;
  readonly recommended: boolean;
  readonly reason?: string;
}

/** The options in drawing order: the recommended one first, the rest in the asker's order. */
export function orderedOptions(view: QuestionCardView): OrderedOption[] {
  const options = view.options ?? [];
  const rec = view.recommended;
  const recIndex = rec !== undefined && Number.isInteger(rec.index) && rec.index >= 0 && rec.index < options.length ? rec.index : -1;
  const rows = options.map((option, index): OrderedOption => {
    if (index !== recIndex) {
      return { index, label: option.label, recommended: false };
    }
    const reason = rec?.reason?.trim();
    return { index, label: option.label, recommended: true, ...(reason !== undefined && reason !== '' ? { reason } : {}) };
  });
  return recIndex <= 0 ? rows : [rows[recIndex]!, ...rows.filter((row) => row.index !== recIndex)];
}

/** What he has chosen so far, until he sends it. */
export interface QuestionDraft {
  /** The picked options by their index in `view.options`, ascending. */
  readonly picks: readonly number[];
  /** What stands in the own-answer field. */
  readonly own: string;
  /** The field is one of his choices (typing in it chose it). */
  readonly ownChosen: boolean;
}

export const EMPTY_DRAFT: QuestionDraft = { picks: [], own: '', ownChosen: false };

/**
 * He picks an option. One answer: it becomes the choice, the field's words stay but are no longer chosen.
 * Several: the option toggles beside whatever else is chosen.
 */
export function pickOption(draft: QuestionDraft, index: number, mode: QuestionMode): QuestionDraft {
  if (mode === 'one') {
    return { picks: [index], own: draft.own, ownChosen: false };
  }
  const picks = draft.picks.includes(index) ? draft.picks.filter((at) => at !== index) : [...draft.picks, index].sort((a, b) => a - b);
  return { ...draft, picks };
}

/**
 * He types in the own-answer field: words in it choose it, an emptied field is no choice. One answer: the
 * picked option lets go, the field is the answer.
 */
export function typeOwn(draft: QuestionDraft, own: string, mode: QuestionMode): QuestionDraft {
  const chosen = own.trim() !== '';
  if (mode === 'one') {
    return { picks: chosen ? [] : draft.picks, own, ownChosen: chosen };
  }
  return { picks: draft.picks, own, ownChosen: chosen };
}

/** His answer as it stands, or null while nothing is chosen. */
export function answerOf(draft: QuestionDraft): QuestionAnswer | null {
  const own = draft.ownChosen ? draft.own.trim() : '';
  if (draft.picks.length === 0 && own === '') {
    return null;
  }
  return { picks: [...draft.picks], ...(own !== '' ? { own } : {}) };
}

/** Send is on once something is chosen. */
export function canSend(draft: QuestionDraft): boolean {
  return answerOf(draft) !== null;
}

/** The lines an answered card shows: the picked options' labels in the asker's order, then his own words. */
export function answerLines(view: QuestionCardView, answer: QuestionAnswer): string[] {
  const options = view.options ?? [];
  const picked = [...answer.picks]
    .sort((a, b) => a - b)
    .map((index) => options[index]?.label)
    .filter((label): label is string => label !== undefined);
  const own = answer.own?.trim() ?? '';
  return own === '' ? picked : [...picked, own];
}

/** The callbacks of one card (`api.ui.createQuestionCard(view, callbacks)`). */
export interface QuestionCardCallbacks {
  /**
   * Draws the card's own Send and is called with the answer when he presses it (or Enter in the field). A
   * promise rests the card until it settles; `false` (or a rejection) keeps the card open, anything else turns it
   * into its answered form. Leave it out where several cards share one Send (a chat's answer, req-810) and
   * collect their answers through `onChange`.
   */
  readonly onSend?: (answer: QuestionAnswer) => void | boolean | Promise<void | boolean>;
  /** Called on every change of his choice: the answer as it stands, or null while nothing is chosen. */
  readonly onChange?: (answer: QuestionAnswer | null) => void;
}

