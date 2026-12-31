import type { DockSide, DockState } from './dock.service';
import type { WidgetId } from './widget-registry';

const SIDES: readonly DockSide[] = ['left', 'right', 'bottom'];

/**
 * `state` with the panels the owner once switched off (`widgets.disabled` in the config) closed and behind the strip's
 * `⋯`. Each only while the view says nothing of it (`DockState.tucked`): what he does with it afterwards stands. One
 * that would stand alone in the bottom dock, which draws no strip, waits there folded.
 */
export function layAside(state: DockState, switchedOff: ReadonlySet<string>): DockState {
  const ids = SIDES.flatMap((side) => state.dock[side]).filter((id) => switchedOff.has(id) && state.tucked[id] === undefined);
  if (ids.length === 0) {
    return state;
  }
  const all = (value: boolean): Record<WidgetId, boolean> => Object.fromEntries(ids.map((id) => [id, value]));
  const open = { ...state.open, ...all(false) };
  const { bottom } = state.dock;
  const folds = bottom.some((id) => ids.includes(id)) && !bottom.some((id) => open[id]) && !state.foldedSides.includes('bottom');
  return {
    ...state,
    open,
    tucked: { ...state.tucked, ...all(true) },
    foldedSides: folds ? [...state.foldedSides, 'bottom'] : state.foldedSides,
  };
}

/** The choices of a stored layout for the panels `known`, whatever shape the blob has. */
export function storedTucked(stored: Partial<DockState>, known: readonly WidgetId[]): Record<WidgetId, boolean> {
  const tucked: unknown = stored.tucked;
  const choices = typeof tucked === 'object' && tucked !== null ? (tucked as Record<WidgetId, unknown>) : {};
  return Object.fromEntries(known.flatMap((id) => (typeof choices[id] === 'boolean' ? [[id, choices[id]]] : [])));
}
