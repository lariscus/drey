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

/** The seam between two columns. */
export const COLUMN_SEAM_PX = 1;

/** The lane of the comments and changes (req-831, board A): all of it, the marker strip's and the scrollbar's 16 px included. */
export const LANE_PX = 288;

/** The text keeps this much beside the lane; under it the cards stand in the text. */
export const LANE_TEXT_MIN_PX = 560;

/** How many readable columns a document area `width` px wide can show side by side; 0 when not one fits. */
export function columnsThatFit(areaWidth: number): number {
  if (!Number.isFinite(areaWidth) || areaWidth <= 0) {
    return 0;
  }
  return Math.floor((areaWidth + COLUMN_SEAM_PX) / (READABLE_COLUMN_PX + COLUMN_SEAM_PX));
}

/** Whether the slider shows: from the width where two readable columns fit (§ 10.2). */
export function sliderShown(areaWidth: number): boolean {
  return columnsThatFit(areaWidth) >= 2;
}

/**
 * Whether the worked column takes the lane (req-831; D-212, the owner's later change of 2026-12-12): the columns
 * are equal at all times, so the lane's 288 px come out of the worked column's own share, as long as the text keeps
 * 560 beside the lane. No column is widened for it: a width that follows the focus moves every column at a switch.
 */
export function laneFits(areaWidth: number, columns: number): boolean {
  if (!Number.isFinite(areaWidth) || areaWidth <= 0 || columns <= 0) {
    return false;
  }
  const column = (areaWidth - (columns - 1) * COLUMN_SEAM_PX) / columns;
  return column - LANE_PX >= LANE_TEXT_MIN_PX;
}

/**
 * The slider's end (req-762, § 10.2): what fits, but never more than the open documents. One at least: a
 * narrower area, or no document, shows one slot.
 */
export function sliderMax(areaWidth: number, documents: number): number {
  return Math.max(1, Math.min(columnsThatFit(areaWidth), documents));
}

/**
 * How many slots the aperture has: the owner's wish (`null` -- as many as fit), never more than the slider's
 * end; one at least while anything is open, none while nothing is. The wish is kept by the caller, so a
 * document opened later or a wider area lifts the count again.
 */
export function shownColumns(wanted: number | null, areaWidth: number, documents: number): number {
  if (documents <= 0) {
    return 0;
  }
  const max = sliderMax(areaWidth, documents);
  return Math.max(1, Math.min(wanted ?? max, max));
}

/**
 * The wish a move of the slider leaves (§ 10.2): the thumb at its end means *as many as fit* and follows the
 * window (`null`); any other place is that fixed count, which a wider window keeps.
 */
export function wishFromSlider(value: number, max: number): number | null {
  const count = Math.max(1, Math.round(value));
  return count >= max ? null : count;
}
