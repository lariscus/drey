import { inAperture } from './pager/pager-window';

/**
 * The band's own rules (req-763): the open documents of the
 * active view in one order, each a pane id, with one of them active -- the middle of the aperture. Pure, so
 * opening, closing, pulling and where the caret goes are tested without Angular.
 */

/** The band and its active entry. `active` is -1 only for an empty band. */
export interface BandState {
  readonly band: readonly string[];
  readonly active: number;
}

/** A new document enters right after the active one and becomes the active one (decision of 2026-12-08, point 3). */
export function enterAfterActive(state: BandState, id: string): BandState {
  const at = state.active < 0 ? state.band.length : state.active + 1;
  const band = [...state.band.slice(0, at), id, ...state.band.slice(at)];
  return { band, active: at };
}

/** Enters `id` right after `anchor`'s entry (a pane coming back, a split adapter); after the active one when `anchor` is not on the band. */
export function enterAfter(state: BandState, anchor: string, id: string): BandState {
  const at = state.band.indexOf(anchor);
  return enterAfterActive(at < 0 ? state : { band: state.band, active: at }, id);
}

/**
 * req-890: `id`, already on the band, moves to stand right after `anchor`, and `anchor` is the active one -- the
 * board keeps its column and the ticket clicked on it takes the column to its right. Unchanged when either is
 * not on the band or they are the same entry.
 */
export function placedAfter(state: BandState, anchor: string, id: string): BandState {
  if (anchor === id || !state.band.includes(anchor) || !state.band.includes(id)) {
    return state;
  }
  const rest = state.band.filter((entry) => entry !== id);
  const at = rest.indexOf(anchor);
  return { band: [...rest.slice(0, at + 1), id, ...rest.slice(at + 1)], active: at };
}

/**
 * `id` leaves the band. Closing the active one makes its right neighbour active -- the band closes up from the
 * right -- and at the band's end the left one; closing another leaves the active one where it is.
 */
export function leaveBand(state: BandState, id: string): BandState {
  const at = state.band.indexOf(id);
  if (at < 0) {
    return state;
  }
  const band = state.band.filter((entry) => entry !== id);
  if (band.length === 0) {
    return { band, active: -1 };
  }
  if (at < state.active) {
    return { band, active: state.active - 1 };
  }
  return { band, active: Math.min(state.active, band.length - 1) };
}

/** The active index pulled `dir` documents along the band, held at its ends. */
export function pulledBy(state: BandState, dir: number): number {
  if (state.band.length === 0) {
    return -1;
  }
  return Math.max(0, Math.min(state.band.length - 1, state.active + dir));
}

/** The entry at `from` moved to `to` (the tab drag); the active document stays active, so its neighbours change. */
export function moveInBand(state: BandState, from: number, to: number): BandState {
  const band = state.band.slice();
  if (from < 0 || from >= band.length) {
    return state;
  }
  const activeId = state.band[state.active];
  const [moved] = band.splice(from, 1);
  band.splice(Math.max(0, Math.min(band.length, to)), 0, moved);
  return { band, active: activeId === undefined ? state.active : band.indexOf(activeId) };
}

/** How the caret moves when the band is pulled (§ 10.3). */
export type CaretOnPull = 'middle' | 'keep';

/**
 * Where the caret is after a pull. A click on a tab, `Ctrl+Alt+←/→` and an opened document put it into the
 * active document's column -- the middle one, or off it near an end of the band (req-775) (`'middle'`): he
 * went there. The arrows `‹ ›` (`'keep'`) leave it with its document while that
 * is still in view; carried out of the aperture, it is in the middle column. `caret` is the band index of the
 * caret's document, -1 when the caret is not on the band (a docked editor) -- a pull then leaves it there
 * under `'keep'`. Returns the band index the caret goes to, or -1 to leave it where it is.
 */
export function caretAfterPull(
  how: CaretOnPull,
  caret: number,
  next: { readonly n: number; readonly active: number; readonly count: number },
): number {
  if (how === 'middle') {
    return next.active;
  }
  if (caret < 0) {
    return -1;
  }
  return inAperture(caret, next.n, next.active, next.count) ? caret : next.active;
}

/**
 * The band a view declares (req-743, § 10.4): its documents lead the band in their order and the middle of
 * them -- the left of two -- is active. `lead` are the declared entries as they stand on the band now.
 */
export function ledBand(state: BandState, lead: readonly string[]): BandState {
  const kept = lead.filter((id, at) => state.band.includes(id) && lead.indexOf(id) === at);
  if (kept.length === 0) {
    return state;
  }
  const band = [...kept, ...state.band.filter((id) => !kept.includes(id))];
  return { band, active: Math.floor((kept.length - 1) / 2) };
}
