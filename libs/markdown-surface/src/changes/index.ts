import type { Extension } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import { changeDecorations } from './decorations';
import { keepingPlace } from './keep-place';
import { changesMargin } from './margin';
import { changesConfig, setShownChanges, shownChanges, type ChangesConfig, type ShownChanges } from './state';
import { changesTheme } from './theme';

/**
 * *Result* and *Changes* of a note (approved pictures 01 and 02): what differs from the text before is shown in place.
 * The host compares (`shared/change-blocks`), says which of the two it shows and takes a place back; the surface only
 * draws. Framework-free like the rest of this library.
 */
export type { ChangesConfig, ChangesLabels, ChangesMode, ShownChanges } from './state';
export { setShownChanges, shownChanges } from './state';

export function changesView(config: ChangesConfig): Extension {
  return [changesConfig.of(config), shownChanges, changeDecorations, changesMargin, changesTheme];
}

/** Shows the places, or takes them away (`null`); the block at the top of the window stays where it is. */
export function showChanges(view: EditorView, shown: ShownChanges | null): void {
  if ((view.state.field(shownChanges, false) ?? null) === shown) {
    return;
  }
  keepingPlace(view, () => view.dispatch({ effects: setShownChanges.of(shown) }));
}
