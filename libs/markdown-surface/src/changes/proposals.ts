import type { Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { keepingPlace } from './keep-place';
import { proposalDecorations } from './proposal-decorations';
import { proposalsMargin } from './proposal-margin';
import { proposalsConfig, setShownProposals, shownProposals, type ProposalsConfig, type ShownProposals } from './proposal-state';
import { proposalsTheme } from './proposal-theme';

/** What waits for his word in a note (approved picture 03), drawn into the text; the host decides what each press does. */
export type { ProposalLabels, ProposalsConfig, ShownProposal, ShownProposals, ShownQuestion } from './proposal-state';

/** Which button was pressed last in a surface: the next one takes the focus when its proposal is gone. */
const pressed = new WeakMap<EditorView, { readonly act: string; readonly index: number }>();

export function proposalsView(config: ProposalsConfig): Extension {
  return [proposalsConfig.of(config), shownProposals, proposalDecorations, proposalsMargin, proposalsTheme];
}

const buttonsIn = (view: EditorView, act: string): HTMLButtonElement[] => [...view.contentDOM.querySelectorAll<HTMLButtonElement>(`.cm-proposal-btn[data-act="${act}"]:not(:disabled)`)];

/** Shows what waits, or takes it away (`null`); the block at the top of the window stays where it is. */
export function showProposals(view: EditorView, shown: ShownProposals | null): void {
  if ((view.state.field(shownProposals, false) ?? null) === shown) {
    return;
  }
  const focused = document.activeElement;
  if (focused instanceof HTMLButtonElement && view.contentDOM.contains(focused) && focused.dataset['act'] !== undefined) {
    const act = focused.dataset['act'];
    pressed.set(view, { act, index: buttonsIn(view, act).indexOf(focused) });
  }
  keepingPlace(view, () => view.dispatch({ effects: setShownProposals.of(shown) }));
  keepFocus(view);
}

/** The keyboard goes from one proposal to the next without looking for it. */
function keepFocus(view: EditorView): void {
  const last = pressed.get(view);
  if (last === undefined || (document.activeElement !== null && document.activeElement !== document.body)) {
    return;
  }
  pressed.delete(view);
  const buttons = buttonsIn(view, last.act);
  (buttons[Math.min(Math.max(0, last.index), buttons.length - 1)] ?? view.contentDOM).focus({ preventScroll: true });
}
