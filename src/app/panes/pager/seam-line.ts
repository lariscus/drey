import { BESIDE_COLUMN_PX } from './pager-fit';

/** A line between two columns or two areas while it is moved. The widths are drawn at once and belong to the layout when it is let go. */
export interface HeldSeam {
  /** How far the line is from where it was taken, to the right. */
  moveTo(dx: number): void;
  release(): void;
}

/** What a line says of itself to a screen reader: the left one's part of its two neighbours, in percent. */
export interface SeamValue {
  readonly now: number;
  readonly min: number;
  readonly max: number;
}

export function seamValueOf(left: number, right: number): SeamValue {
  const pair = left + right;
  const percent = (px: number): number => (pair === 0 ? 50 : Math.round((px / pair) * 100));
  return { now: percent(left), min: percent(BESIDE_COLUMN_PX), max: percent(pair - BESIDE_COLUMN_PX) };
}

/** What the line itself needs to know (`Seam`). */
export interface SeamLine {
  value(): SeamValue;
  /** `null` where neither neighbour has anything to give. */
  hold(): HeldSeam | null;
  /** Both neighbours get the same width. */
  even(): void;
}
