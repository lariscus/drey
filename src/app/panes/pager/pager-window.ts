/**
 * The fixed aperture over the band (req-763): `count` slots side by side, the
 * band laid under them. The active document stands in the middle slot -- unless that would carry the aperture
 * past the band's first or last document: **the band stops at its ends** (req-775, the owner's later change of
 * 2026-12-08). With at least as many documents as slots the aperture never shows an empty slot; near an end
 * the active document stands where it is, off the middle. Only with fewer documents than slots are slots empty,
 * the active one in the middle. Pure, so the layout is tested without Angular.
 */

/** The middle slot of `count`: slot 1 of 1, the left of 2, the second of 3, the second of 4, the third of 5. */
export function middleSlot(count: number): number {
  return Math.max(0, Math.floor((count - 1) / 2));
}

/**
 * The band index the aperture's first slot shows: the active document in the middle, held so the aperture stays
 * on the band while it holds at least `count` documents. Negative only with fewer documents than slots.
 */
export function apertureStart(n: number, active: number, count: number): number {
  const centred = active - middleSlot(count);
  if (n < count) {
    return centred;
  }
  return Math.max(0, Math.min(n - count, centred));
}

/** The band index each slot shows, left to right; `null` for an empty slot. Nothing when the band is empty. */
export function apertureSlots(n: number, active: number, count: number): (number | null)[] {
  if (n <= 0 || count <= 0 || active < 0 || active >= n) {
    return [];
  }
  const start = apertureStart(n, active, count);
  return Array.from({ length: count }, (_, at) => {
    const index = start + at;
    return index >= 0 && index < n ? index : null;
  });
}

/** Whether band index `index` is in view. */
export function inAperture(index: number, n: number, active: number, count: number): boolean {
  if (index < 0 || index >= n || active < 0 || active >= n || count <= 0) {
    return false;
  }
  const start = apertureStart(n, active, count);
  return index >= start && index < start + count;
}

/** Whether `‹` (`dir` -1) or `›` (1) can pull: the first or the last document is not yet in view. */
export function canTurn(n: number, active: number, count: number, dir: 1 | -1): boolean {
  if (n <= 0 || active < 0 || active >= n || count <= 0) {
    return false;
  }
  const start = apertureStart(n, active, count);
  return dir < 0 ? start > 0 : start + count < n;
}

/**
 * The active index after `‹ ›`: the aperture moves one document and the active one is the middle of where it
 * now stands. At an end nothing moves -- the active index is returned unchanged.
 */
export function turnedActive(n: number, active: number, count: number, dir: 1 | -1): number {
  if (!canTurn(n, active, count, dir)) {
    return active;
  }
  return apertureStart(n, active, count) + dir + middleSlot(count);
}
