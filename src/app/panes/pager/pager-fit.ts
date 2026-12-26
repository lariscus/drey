/**
 * The measures of the document area's aperture (req-763), in one place.
 *
 * A slot is 768 px wide (the owner's decision of 2026-12-08, point 2): the 600 px column of text at the default
 * size, and at 20 px still nearly its whole 750, with 24 px on each side;
 * two columns meet at a 1 px seam. The aperture has as many slots as readable columns fit the measured width
 * of the document area -- whatever the docks leave -- and one slot at the area's own width under two. There
 * is no window width from which this starts: the rule is what fits (the 2295 px threshold went with req-763).
 */
export const READABLE_COLUMN_PX = 768;

/**
 * The least width of a column he asked for himself ("open beside", the owner's decision of 2026-12-24). The
 * readable 768 stays the rule for what Drey does by itself; asked for two notes side by side, he gets them in
 * narrower columns, so a 1600 px window with both side panels open shows both. 420 is the floor under which a
 * column no longer serves.
 */
export const BESIDE_COLUMN_PX = 420;

/** The least height of an area, its tab row included (ADR-0156). */
export const AREA_HEIGHT_PX = 240;

/** The seam between two columns, and between two areas above each other. */
export const COLUMN_SEAM_PX = 1;

/** The lane of the comments and changes (req-831, board A): all of it, the marker strip's and the scrollbar's 16 px included. */
export const LANE_PX = 288;

/** The text keeps this much beside the lane; under it the cards stand in the text. */
export const LANE_TEXT_MIN_PX = 560;

/** How many columns of `columnPx` (readable ones by default) fit a document area `areaWidth` px wide; 0 when not one. Heights count the same way. */
export function columnsThatFit(areaWidth: number, columnPx = READABLE_COLUMN_PX): number {
  if (!Number.isFinite(areaWidth) || areaWidth <= 0) {
    return 0;
  }
  return Math.floor((areaWidth + COLUMN_SEAM_PX) / (columnPx + COLUMN_SEAM_PX));
}

/** The most columns he can ask for, with "open beside" or the slider: what fits at 420 px, never more than the open documents. */
export function besideMax(areaWidth: number, documents: number): number {
  return Math.max(1, Math.min(columnsThatFit(areaWidth, BESIDE_COLUMN_PX), documents));
}

/** Whether the slider shows: from the width where two readable columns fit (§ 10.2), and whenever two or more are shown. */
export function sliderShown(areaWidth: number, shown: number): boolean {
  return columnsThatFit(areaWidth) >= 2 || shown >= 2;
}

/**
 * Whether a worked column `columnPx` wide takes the lane (req-831; D-212, the owner's later change of 2026-12-12): the
 * lane's 288 px come out of the column's own width, as long as the text keeps 560 beside the lane. No column is
 * widened for it: a width that follows the focus moves every column at a switch.
 */
export function laneFits(columnPx: number): boolean {
  return columnPx - LANE_PX >= LANE_TEXT_MIN_PX;
}

/**
 * As many readable columns as fit (req-762, § 10.2), but never more than the open documents. One at least: a
 * narrower area, or no document, shows one slot.
 */
export function sliderMax(areaWidth: number, documents: number): number {
  return Math.max(1, Math.min(columnsThatFit(areaWidth), documents));
}

/**
 * How many slots the aperture has: the owner's wish (`null` -- as many as fit), never more than
 * readable columns fit; one at least while anything is open, none while nothing is. The wish is kept by the caller, so a
 * document opened later or a wider area lifts the count again. `beside` is the count he asked for
 * beyond that, with "open beside" or the slider (`null` -- none): it lifts the result over the readable rule while every column keeps 420 px.
 */
export function shownColumns(wanted: number | null, areaWidth: number, documents: number, beside: number | null = null): number {
  if (documents <= 0) {
    return 0;
  }
  const max = sliderMax(areaWidth, documents);
  const ruled = Math.max(1, Math.min(wanted ?? max, max));
  return Math.max(ruled, Math.min(beside ?? 1, besideMax(areaWidth, documents)));
}

/**
 * The wish a move of the slider leaves (§ 10.2): the thumb at `max`, the readable columns, means *as many as fit* and follows the
 * window (`null`); any other place is that fixed count, which a wider window keeps.
 */
export function wishFromSlider(value: number, max: number): number | null {
  const count = Math.max(1, Math.round(value));
  return count >= max ? null : count;
}
