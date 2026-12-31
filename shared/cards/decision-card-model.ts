/**
 * What the card of a waiting question shows (ADR-0148): the parts of the form, or what there is of them. The card is
 * drawn from any of them, because an incomplete question must reach the owner too and be answerable.
 *
 * It differs from the short question card of a chat in one rule: a picked option and his own words go together, the
 * words are a comment on the pick. Words alone are a full answer.
 */
import type { AskEffort, AskFault, AskLevel } from './decision-ask';
import type { QuestionAnswer, QuestionDraft } from './question-card-model';

export interface DecisionCardOption {
  readonly label: string;
  readonly reason?: string;
  readonly effort?: AskEffort;
  /** SDK 1.285 (ADR-0228): the address of a picture of it. Answers with pictures stand side by side; a click shows one large. */
  readonly picture?: string;
}

/** Something to look at; the host opens it (`onShow` with its index). */
export interface DecisionCardShow {
  readonly label: string;
  readonly kind: 'picture' | 'file';
  /** Why it cannot be opened now: it stays in its place, greyed. */
  readonly closed?: string;
}

export interface DecisionCardView {
  /** Names the question: another key is another question, and his draft goes. */
  readonly key: string;
  readonly title: string;
  readonly stakes?: { readonly level: AskLevel; readonly why?: string };
  readonly until?: { readonly date: string; readonly why?: string };
  readonly about?: string;
  readonly show?: readonly DecisionCardShow[];
  readonly ifNothing?: string;
  readonly question?: string;
  readonly options?: readonly DecisionCardOption[];
  /** The recommended option, by its index in `options`. */
  readonly recommended?: number;
  /** What the asker left out, and how often it was asked to complete it. */
  readonly incomplete?: { readonly faults: readonly AskFault[]; readonly returns: number };
  /** In place in a narrow panel: the question, the options and the field; the row above has the title. */
  readonly narrow?: boolean;
}

export interface DecisionCardCallbacks {
  /** Every change of his choice: the answer as it stands, or null while there is none. */
  readonly onChange?: (answer: QuestionAnswer | null) => void;
  /** Enter in the field: he wants it sent. The host sends and says how it went. */
  readonly onSend?: () => void;
  /** He opens the `show` entry at this index. */
  readonly onShow?: (index: number) => void;
}

/** He picks an option beside whatever he wrote; the picked one again takes it back. */
export function pickDecision(draft: QuestionDraft, index: number): QuestionDraft {
  return { ...draft, picks: draft.picks.includes(index) ? [] : [index] };
}

/** The draft an answer stands for, to draw what he had begun. */
export function draftOf(answer: QuestionAnswer | null): QuestionDraft {
  const own = answer?.own ?? '';
  return { picks: answer?.picks ?? [], own, ownChosen: own.trim() !== '' };
}
