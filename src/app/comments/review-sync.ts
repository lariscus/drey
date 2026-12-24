/**
 * The sidecar's line fields brought up to date with the note as saved (ADR-0113, MRSF §7.3): a thread's anchor and,
 * for a change, every further place (req-830); `anchored_text` where the passage changed, `selected_text` never
 * touched; an open change's places record their context there too (`x_drey_before` / `x_drey_after`,
 * D-280), so a place found again — and a place of a sidecar written before — carries it from the
 * next save on. Pure; `ReviewDoc.syncLineFields` writes what this answers.
 */
import {
  contextOf,
  isSuggestion,
  placesOf,
  rangeOf,
  spanOf,
  type MrsfComment,
  type MrsfCommentPatch,
  type MrsfPlace,
  type MrsfSpan,
  type PlaceContext,
} from '../../../shared/review';
import type { ThreadPlace } from './change-fit';

/** A further place of a change with its anchor fields set to `span` and `anchored_text` to what differs there (`null`: nothing differs). */
function placeAt(place: MrsfPlace, span: MrsfSpan, text: string, context: PlaceContext | null): MrsfPlace {
  const anchored = place.selected_text === undefined ? (place.anchored_text ?? null) : text === place.selected_text ? null : text;
  return {
    x_drey_proposed: place.x_drey_proposed,
    ...(place.x_drey_insert === 'after' ? { x_drey_insert: 'after' as const } : {}),
    ...(place.selected_text === undefined ? {} : { selected_text: place.selected_text }),
    ...span,
    ...(anchored === null ? {} : { anchored_text: anchored }),
    ...(context === null
      ? { ...(place.x_drey_before === undefined ? {} : { x_drey_before: place.x_drey_before }), ...(place.x_drey_after === undefined ? {} : { x_drey_after: place.x_drey_after }) }
      : { x_drey_before: context.before, x_drey_after: context.after }),
  };
}

/** Whether a change's stored further places and the ones `text` gives now say the same. */
function samePlaces(stored: readonly MrsfPlace[], now: readonly MrsfPlace[]): boolean {
  const fields = ['line', 'end_line', 'start_column', 'end_column', 'anchored_text', 'selected_text', 'x_drey_before', 'x_drey_after'] as const;
  return stored.length === now.length && now.every((place, i) => fields.every((field) => place[field] === stored[i]![field]));
}

/**
 * Whether a passage of the thread has collapsed to nothing while its text was not empty — the editor replaced the
 * whole document (a reload in place) and the thread is not found again yet. Such a position is never written.
 */
function collapsed(root: MrsfComment, at: readonly ThreadPlace[]): boolean {
  const texts = isSuggestion(root) ? placesOf(root).map((place) => place.selected_text ?? '') : [root.selected_text ?? ''];
  return texts.some((text, i) => text !== '' && at[i] !== undefined && at[i]!.from === at[i]!.to);
}

/** The line fields of one thread as `text` has them at `at`; `null` when they already say so or it points nowhere. */
export function syncPatch(root: MrsfComment, at: readonly ThreadPlace[], text: string): MrsfCommentPatch | null {
  const first = at[0];
  if (first?.from === undefined || first.to === undefined || root.selected_text === undefined || collapsed(root, at)) {
    return null;
  }
  const firstText = text.slice(first.from, first.to);
  const anchored = firstText === root.selected_text ? null : firstText;
  // Only an open change is placed by its context; a comment and a settled change keep what they have.
  const open = isSuggestion(root) && !root.resolved;
  const contextAt = (from: number, to: number): PlaceContext | null => (open ? contextOf(text, from, to) : null);
  const context = contextAt(first.from, first.to);
  const further: MrsfPlace[] = isSuggestion(root)
    ? (root.x_drey_places ?? []).map((place, i): MrsfPlace => {
        const one = at[i + 1];
        return one?.from !== undefined && one.to !== undefined
          ? placeAt(place, spanOf(text, one.from, one.to), text.slice(one.from, one.to), contextAt(one.from, one.to))
          : place;
      })
    : [];
  const span = spanOf(text, first.from, first.to);
  const old = rangeOf(text, root);
  const same =
    old !== null &&
    old.from === first.from &&
    old.to === first.to &&
    root.end_line === span.end_line &&
    (root.anchored_text ?? null) === anchored &&
    (context === null || (root.x_drey_before === context.before && root.x_drey_after === context.after)) &&
    samePlaces(root.x_drey_places ?? [], further);
  const contextPatch = context === null ? {} : { x_drey_before: context.before, x_drey_after: context.after };
  return same ? null : { ...span, anchored_text: anchored, ...contextPatch, ...(further.length === 0 ? {} : { x_drey_places: further }) };
}
