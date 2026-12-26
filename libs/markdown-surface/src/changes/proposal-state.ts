import { type EditorState, Facet, StateEffect, StateField } from '@codemirror/state';
import type { ChangedPlace, TextSpan } from '../../../../shared/change-blocks';
import { narrowedChanges } from '../live-preview/table-width';
import { mapPlace, mapSpan } from './state';

/**
 * What waits for his word in a note: proposals and questions. The note's own text is the old side and stays as it is
 * until he accepts. The host finds them and sets them ({@link setShownProposals}); while he types they move along.
 */

/** One thing to decide: its places in the note as it stands (`proposedUnits` of `shared/change-blocks`). */
export interface ShownProposal {
  /** Without a blank: it names elements. */
  readonly id: string;
  readonly places: readonly ChangedPlace[];
  /** Why, in the words of whoever proposed it; may be empty. */
  readonly reason: string;
  /** What he has to know before he decides, e.g. that the text under it has changed. */
  readonly notice: string | null;
  /** It can still be written into the note. */
  readonly takes: boolean;
}

/** A point only he can decide, with answers that are ready to take. */
export interface ShownQuestion extends TextSpan {
  readonly id: string;
  readonly text: string;
  /** `takes`: the passage the answer replaces still stands in the note. */
  readonly answers: readonly { readonly text: string; readonly takes: boolean }[];
}

export interface ShownProposals {
  readonly proposals: readonly ShownProposal[];
  readonly questions: readonly ShownQuestion[];
}

export interface ProposalLabels {
  /** Above the text a proposal replaces. */
  readonly note: string;
  /** Above the one it brings. */
  readonly proposed: string;
  readonly accept: string;
  readonly reject: string;
  /** On the button of one answer. */
  readonly take: string;
  /** Why an answer's button is off. */
  readonly takeGone: string;
  /** Puts a question away without an answer. */
  readonly resolve: string;
}

export interface ProposalsConfig {
  readonly labels: ProposalLabels;
  onAccept(id: string): void;
  onReject(id: string): void;
  onTake(id: string, answer: number): void;
  onResolve(id: string): void;
}

export const proposalsConfig = Facet.define<ProposalsConfig, ProposalsConfig | null>({ combine: (values) => values[0] ?? null });

export const setShownProposals = StateEffect.define<ShownProposals | null>();

export const shownProposals = StateField.define<ShownProposals | null>({
  create: () => null,
  update(value, tr) {
    let next = value;
    if (next !== null && tr.docChanged) {
      const changes = narrowedChanges(tr);
      next = {
        proposals: next.proposals.map((one) => ({ ...one, places: one.places.map((place) => mapPlace(place, changes)) })),
        questions: next.questions.map((one) => mapSpan(one, changes)),
      };
    }
    for (const effect of tr.effects) {
      if (effect.is(setShownProposals)) {
        next = effect.value;
      }
    }
    return next;
  },
});

/** What is drawn, with the words to draw it; `null`: nothing. */
export function proposalsIn(state: EditorState): (ShownProposals & { readonly config: ProposalsConfig }) | null {
  const shown = state.field(shownProposals, false) ?? null;
  const config = state.facet(proposalsConfig);
  return shown === null || config === null ? null : { ...shown, config };
}

/**
 * Whether a proposal waits in the same block or row: then the words before are not drawn there as well, for nobody
 * could tell which of three texts is which. The bar and the way back stay.
 */
export function meetsProposal(state: EditorState, { shown }: Pick<ChangedPlace, 'shown'>): boolean {
  const proposals = state.field(shownProposals, false)?.proposals ?? [];
  return proposals.some(({ places }) => places.some((place) => place.shown.from <= shown.to && shown.from <= place.shown.to));
}
